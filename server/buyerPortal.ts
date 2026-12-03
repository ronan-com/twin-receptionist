import type { TransactionSQL } from "bun";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { buyerPortalSessionPrefix, cookieValue, sessionCookie, sessionTokenHash, singleAgency } from "./accounts";
import { buyerPortalConfig } from "./buyerPortalConfig";
import { sql } from "./db";

const base = "/api/buyer-portal/";
const verifierCookie = "__Host-buyer-portal";
const randomShape = /^[A-Za-z0-9_-]{43}$/;
const sessionSeconds = 15 * 60;
const headers = {
  "Cache-Control": "no-store",
  // Same-origin form submissions need their real Origin for CSRF protection.
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};
const stale = "This sign-in has expired or your account has changed. Open your buyer portal and try again.";
const issuerUnavailable = "The buyer portal could not confirm this sign-in. Try again from the portal.";
const wrongSession = "Another account or support view is open. Sign out of it before opening your dashboard from the buyer portal.";

const sign = (key: string, value: string) => createHmac("sha256", key).update(value).digest("base64url");
const initialGeneration = "00000000-0000-0000-0000-000000000000";
const challengeOf = (key: string, generation: string, nonce: string) => {
  const verifier = sign(key, `buyer-portal:v1:verifier\n${generation}\n${nonce}`);
  return createHash("sha256").update(verifier).digest("base64url");
};
const sameDigest = (a: string, b: string) => randomShape.test(a) && randomShape.test(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const cookie = (value: string, seconds: number) => `${verifierCookie}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`;

function cookies(req: Request, name: string): string[] {
  return (req.headers.get("cookie") ?? "").split(";").map(part => part.trim())
    .filter(part => part.startsWith(name + "=")).map(part => part.slice(name.length + 1));
}

function redirect(location: string, setCookies: string[] = []) {
  const h = new Headers({ ...headers, Location: location });
  for (const item of setCookies) h.append("Set-Cookie", item);
  return new Response(null, { status: 303, headers: h });
}

function page(content: string, status = 200, script = "") {
  const nonce = randomBytes(18).toString("base64");
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Buyer portal sign-in</title></head><body><main><h1>Buyer portal sign-in</h1>${content}</main>${script ? `<script nonce="${nonce}">${script}</script>` : ""}</body></html>`, {
    status, headers: { ...headers, "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` },
  });
}
const failure = (message: string, status = 403) => page(`<p>${message}</p><a href="/login">Go to normal sign-in</a>`, status);

type Claims = { v: 1; aud: string; buyerId: string; email: string; challenge: string; jti: string; iat: number; exp: number };
type Config = NonNullable<ReturnType<typeof buyerPortalConfig>>;

function verifyTicket(ticket: string, config: Config): Claims | null {
  const match = /^([A-Za-z0-9_-]{1,3000})\.([A-Za-z0-9_-]{43})$/.exec(ticket);
  if (!match || !sameDigest(match[2], sign(config.callKey, "buyer-portal:v1:handoff\n" + match[1]))) return null;
  try {
    const c = JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"));
    const now = Math.floor(Date.now() / 1000);
    if (c.v !== 1 || c.aud !== config.audience || typeof c.buyerId !== "string" || !/^[1-9]\d{0,15}$/.test(c.buyerId)
      || typeof c.email !== "string" || c.email.length > 254 || c.email !== c.email.toLowerCase()
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)
      || typeof c.jti !== "string" || !randomShape.test(c.jti) || typeof c.challenge !== "string" || !randomShape.test(c.challenge)
      || !Number.isSafeInteger(c.exp) || !Number.isSafeInteger(c.iat) || c.iat > now
      || c.exp <= now || c.exp - c.iat > 60) return null;
    return c;
  } catch {
    return null;
  }
}

async function formTicket(req: Request) {
  if (req.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded") return "";
  const reader = req.body?.getReader();
  if (!reader) return "";
  const bytes: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.length;
    if (size > 4096) { await reader.cancel(); return ""; }
    bytes.push(chunk.value);
  }
  const values = new URLSearchParams(Buffer.concat(bytes).toString("utf8")).getAll("ticket");
  return values.length === 1 ? values[0] : "";
}

type Owner = { user_id: string; org_id: string; email: string };
type Browser = { user_id: string; org_id: string | null; support: boolean; viewing: boolean; buyer_portal: boolean };

// Inspect the original session row. sessionFrom() can repair the current org,
// clear a stale view or end a disabled support session, which would hide who clicked.
async function browserSession(tx: TransactionSQL, token: string): Promise<Browser | null> {
  if (!token || token.length > 100) return null;
  const [s] = await tx`
    select s.user_id, s.support or u.support as support, s.buyer_portal,
      s.view_org_id is not null or s.view_client_id is not null or s.support_scoped_client_id is not null as viewing,
      case when s.buyer_portal then s.org_id else
        coalesce(s.org_id, (select org_id from memberships where user_id = s.user_id order by created_at limit 1)) end as org_id
    from sessions s join users u on u.id = s.user_id
    where token_hash = ${sessionTokenHash(token)} and s.buyer_portal = ${token.startsWith(buyerPortalSessionPrefix)}
      and s.expires_at > clock_timestamp() for share of s, u`;
  return (s as Browser | undefined) ?? null;
}

async function localOwner(tx: TransactionSQL, email: string | null, sessionHash: string | null): Promise<Owner | null> {
  const [owner] = await tx`
    select lower(trim(u.email)) as email, m.org_id, m.user_id from users u
    join memberships m on m.user_id = u.id join orgs o on o.id = m.org_id
    where (${email}::text is null or lower(trim(u.email)) = ${email})
      and (${sessionHash}::text is null or u.id = (select user_id from sessions where token_hash = ${sessionHash}))
      and m.role = 'owner' and not u.support and not o.sandbox and o.suspended_at is null
      and not exists (select 1 from orgs other where not other.sandbox and other.id <> o.id)
      and not exists (select 1 from users other where other.id <> u.id and lower(trim(other.email)) = lower(trim(u.email)))
    for share of m, u, o`;
  return (owner as Owner | undefined) ?? null;
}

function sameOwner(session: Browser, owner: Owner) {
  return !session.support && !session.viewing && session.user_id === owner.user_id && session.org_id === owner.org_id;
}

async function finish(req: Request, config: Config, request: typeof fetch) {
  const proof = cookies(req, verifierCookie);
  if (proof.length !== 1 || !randomShape.test(proof[0])) return failure(stale);
  const ticket = await formTicket(req);
  const claims = verifyTicket(ticket, config);
  if (!claims) return failure(stale);
  const [before] = await sql`select generation from buyer_portal_link where singleton`;
  const generation = before?.generation ?? initialGeneration;
  // A copied ticket without the browser proof cannot even burn the real
  // buyer's ticket at Sage. Check the generation again under the pairing lock.
  if (!sameDigest(claims.challenge, challengeOf(config.callKey, generation, proof[0]))) return failure(stale);

  // The signed ticket is necessary but insufficient. Sage atomically consumes
  // it under this installation's separate outbound credential and checks the
  // current buyer and portal session. Never put either shared key in a browser.
  try {
    const res = await request(config.issuer + "/buyer/redeem", {
      method: "POST", headers: { Authorization: "Bearer " + config.syncKey, "Content-Type": "application/json" },
      body: JSON.stringify({ ticket }), redirect: "error", signal: AbortSignal.timeout(5000),
    });
    if (res.status >= 500) return failure(issuerUnavailable, 503);
    if (res.status !== 200) return failure(stale);
    const result = await res.json() as { ok?: boolean } | null;
    if (result?.ok !== true) return failure(stale);
  } catch {
    return failure(issuerUnavailable, 503);
  }

  return sql.begin(async tx => {
    // Serialize first pairing, disabling, re-pairing, and session creation,
    // including when two independent app replicas handle the same buyer.
    await tx`select pg_advisory_xact_lock(727274036)`;
    const owner = await localOwner(tx, claims.email, null);
    if (!owner) return failure("Your verified buyer email does not match a current owner of this agency.");
    const current = await browserSession(tx, cookieValue(req));
    if (current && !sameOwner(current, owner)) return failure(wrongSession, 409);
    const [link] = await tx`select *, lower(trim(owner_email)) as email from buyer_portal_link where singleton`;
    if (link && (!link.enabled || link.org_id !== owner.org_id || link.user_id !== owner.user_id
      || link.email !== owner.email || (link.buyer_id !== null && link.buyer_id !== claims.buyerId))) {
      return failure("This portal account cannot open the dashboard. An agency owner can manage the link in Settings.");
    }
    if (claims.exp <= Math.floor(Date.now() / 1000) || generation !== (link?.generation ?? initialGeneration)) return failure(stale);
    if (!link?.buyer_id) {
      await tx`insert into buyer_portal_link (org_id, user_id, owner_email, buyer_id, enabled, generation)
        values (${owner.org_id}, ${owner.user_id}, ${owner.email}, ${claims.buyerId}, true, ${initialGeneration})
        on conflict (singleton) do update set buyer_id = excluded.buyer_id`;
      await tx`insert into audit_log (org_id, actor, action, detail)
        values (${owner.org_id}, ${owner.user_id}, 'buyer_portal.paired', '{}'::jsonb)`;
    }
    const clearProof = cookie("", 0);
    // Preserve the matching owner's password/first-login session and its privileges.
    if (current) return redirect("/admin", [clearProof]);
    const token = buyerPortalSessionPrefix + randomBytes(32).toString("base64url");
    await tx`delete from sessions where buyer_portal and expires_at <= now()`;
    // A redemption already approved at Sage may be delayed before this insert.
    // Bound its local lifetime from signed issuance as well as the DB clock.
    await tx`insert into sessions (token_hash, user_id, org_id, expires_at, buyer_portal)
      values (${sessionTokenHash(token)}, ${owner.user_id}, ${owner.org_id},
        least(now() + ${sessionSeconds}::int * interval '1 second', to_timestamp(${claims.iat + sessionSeconds})), true)`;
    return redirect("/admin", [sessionCookie(req, token, sessionSeconds), clearProof]);
  });
}

async function settings(req: Request, action: "settings" | "unlink" | "repair") {
  const token = cookieValue(req);
  if (!token || token.length > 100) return failure("Open this page from the agency owner's account.");
  return sql.begin(async tx => {
    await tx`select pg_advisory_xact_lock(727274036)`;
    // Owner first, then session. Membership removal also changes these in that order.
    const owner = await localOwner(tx, null, sessionTokenHash(token));
    const current = await browserSession(tx, token);
    if (!current || current.support || current.viewing) return failure("Open this page from the agency owner's account.", 403);
    if (!owner || !sameOwner(current, owner)) return failure(wrongSession, 403);
    const [link] = await tx`select *, lower(trim(owner_email)) as email from buyer_portal_link where singleton`;
    if (current.buyer_portal && (!link?.enabled || !link.buyer_id || link.user_id !== owner.user_id || link.org_id !== owner.org_id || link.email !== owner.email)) return failure(stale);
    if (action === "settings") {
      const status = !link ? "Ready for the first verified owner sign-in." : !link.enabled ? "Unlinked." :
        !link.buyer_id ? "Ready to pair on the next verified sign-in." : "Linked.";
      return page(`<p>${status}</p><p>Unlink ends dashboard sessions opened through the portal. Re-pair allows your own verified buyer email to link this owner account on the next visit.</p>
        <form method="post" action="${base}unlink"><button>Unlink portal sign-in</button></form>
        <form method="post" action="${base}repair"><button>Re-pair with my owner account</button></form>
        <p><a href="/admin/settings?tab=account">Back to account settings</a></p>`);
    }
    await tx`insert into buyer_portal_link (org_id, user_id, owner_email, enabled, generation)
      values (${owner.org_id}, ${owner.user_id}, ${owner.email}, ${action === "repair"}, ${crypto.randomUUID()})
      on conflict (singleton) do update set org_id = excluded.org_id, user_id = excluded.user_id,
        owner_email = excluded.owner_email, buyer_id = null, enabled = excluded.enabled, generation = excluded.generation`;
    await tx`delete from sessions where buyer_portal`;
    await tx`insert into audit_log (org_id, actor, action, detail)
      values (${owner.org_id}, ${owner.user_id}, ${"buyer_portal." + action}, '{}'::jsonb)`;
    return page(`<p>${action === "repair" ? "Ready to re-pair. Open your buyer portal and visit the dashboard." : "Portal sign-in unlinked."}</p><a href="/login">Return to dashboard sign-in</a>`);
  });
}

export async function buyerPortalRoute(req: Request, request: typeof fetch = fetch): Promise<Response> {
  const config = buyerPortalConfig();
  const url = new URL(req.url);
  const host = req.headers.get("host") ?? url.host;
  if (!singleAgency() || !config || host.toLowerCase() !== config.host || !url.pathname.startsWith(base)) return failure("Unavailable.", 404);
  const action = url.pathname.slice(base.length);
  if (req.method === "GET") {
    if (action === "capability") {
      const nonce = url.searchParams.get("nonce") ?? "";
      if (!randomShape.test(nonce)) return failure("Invalid challenge.", 400);
      const proof = sign(config.callKey, `buyer-portal:v1:capability\n${nonce}\n${config.audience}`);
      return Response.json({ proof }, { headers });
    }
    if (action === "start") {
      const verifier = randomBytes(32).toString("base64url");
      const [link] = await sql`select generation from buyer_portal_link where singleton`;
      const params = new URLSearchParams({ aud: config.audience, challenge: challengeOf(config.callKey, link?.generation ?? initialGeneration, verifier) });
      return redirect(config.issuer + "/buyer/authorize?" + params, [cookie(verifier, 180)]);
    }
    if (action === "return") {
      // The browser never requests a URL containing the ticket. Strip it from
      // history before posting from this origin, where all native session cookies apply.
      return page('<p>Opening your dashboard…</p><noscript>Enable JavaScript or <a href="/login">use normal sign-in</a>.</noscript><form method="post" action="/api/buyer-portal/return"><input type="hidden" name="ticket"></form>', 200,
        'const ticket = location.hash.slice(1); history.replaceState(null, "", location.pathname); document.forms[0].elements.ticket.value = ticket; document.forms[0].submit();');
    }
  }
  if (req.method === "POST" && req.headers.get("origin") !== config.audience) return failure("Open this page from your agency dashboard.");
  if (cookies(req, "twin_sid").length > 1) return failure(wrongSession, 409);
  if (req.method === "POST" && action === "return") return finish(req, config, request);
  if (req.method === "GET" && action === "settings") return settings(req, action);
  if (req.method === "POST" && (action === "unlink" || action === "repair")) return settings(req, action);
  return failure("Unavailable.", 404);
}
