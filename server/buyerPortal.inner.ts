import { beforeAll, beforeEach, expect, test } from "bun:test";
import { createHmac, randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { hashToken, sessionFrom, signOut, startSession } from "./accounts";
import { buyerPortalRoute } from "./buyerPortal";
import { migrate, sql } from "./db";

const audience = "https://app.agency.example";
const issuer = "https://installer.example";
const callKey = "sc_" + "C".repeat(43), syncKey = "st_" + "S".repeat(43);
const base = "/api/buyer-portal/";
const org = crypto.randomUUID();
const emails = {
  owner: "owner@agency.example", other: "other-owner@agency.example", admin: "admin@agency.example",
  member: "staff@agency.example", customer: "client@agency.example", support: "support@agency.example",
};
type Identity = keyof typeof emails;
const ids = Object.fromEntries(Object.keys(emails).map(role => [role, crypto.randomUUID()])) as Record<Identity, string>;
const email = emails.owner;
const nonce = () => randomBytes(32).toString("base64url");
const hmac = (input: string) => createHmac("sha256", callKey).update(input).digest("base64url");

// Sage's online redemption is the single-use authority. Keep this stand-in off
// the network; the two real handlers are exercised together in the last test.
const spent = new Set<string>();
let active = true;
let exchanges = 0;
const exchange = (async (target: RequestInfo | URL, init?: RequestInit) => {
  expect(String(target)).toBe(issuer + "/buyer/redeem");
  expect(init?.redirect).toBe("error");
  expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer " + syncKey);
  const { ticket } = JSON.parse(String(init?.body));
  exchanges++;
  if (!active || spent.has(ticket)) return Response.json({ ok: false }, { status: 403 });
  spent.add(ticket);
  return Response.json({ ok: true });
}) as typeof fetch;

function requireFixtureDatabase() {
  const name = new URL(process.env.DATABASE_URL ?? "").pathname;
  if (!/^\/buyer_portal_test_[a-f0-9]{32}$/.test(name)) throw new Error("Run the isolated buyerPortal.db.test.ts launcher");
}

beforeAll(async () => {
  requireFixtureDatabase();
  await migrate();
  await sql`insert into orgs (id,name) values (${org},'Example Agency')`;
  for (const [key, address] of Object.entries(emails)) {
    const role = key as Identity;
    await sql`insert into users (id,email,password_hash,platform_admin,support,password_unset)
      values (${ids[role]},${address},'fixture',${role === "owner"},${role === "support"},true)`;
    if (role !== "support") await sql`insert into memberships (user_id,org_id,role)
      values (${ids[role]},${org},${role === "other" ? "owner" : role})`;
  }
  await sql`insert into first_logins (token_hash,user_id,expires_at) values (${hashToken("fixture welcome")},${ids.owner},now()+interval '24 hours')`;
  await sql`insert into password_resets (token_hash,user_id,expires_at) values (${hashToken("fixture reset")},${ids.owner},now()+interval '1 hour')`;
}, 60_000);

beforeEach(async () => {
  requireFixtureDatabase();
  await sql`delete from buyer_portal_link`;
  await sql`delete from sessions`;
  await sql`update memberships set role='owner' where user_id=${ids.owner}`;
  await sql`update users set email=${emails.other} where id=${ids.other}`;
  await sql`update users set email=${email}, support=false where id=${ids.owner}`;
  await sql`update orgs set suspended_at=null where id=${org}`;
  Object.assign(process.env, { UNIFIED_BUYER_PORTAL: "1", SINGLE_AGENCY: "1", PUBLIC_URL: audience,
    SUPPORT_SYNC_URL: issuer + "/api/sync", SUPPORT_SYNC_TOKEN: syncKey, SUPPORT_CALL_TOKEN: callKey });
  active = true;
  spent.clear();
  exchanges = 0;
});

function get(path: string, cookie = "") {
  return new Request(audience + base + path, { headers: { Cookie: cookie } });
}
function post(path: string, cookie: string, ticket = "", origin: string | null = audience) {
  return new Request(audience + base + path, { method: "POST",
    headers: { ...(origin === null ? {} : { origin }), cookie, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ticket }).toString() });
}
const run = (req: Request) => buyerPortalRoute(req, exchange);
const session = async (role: Identity) => "twin_sid=" + await startSession(ids[role], org);
const authCookie = (res: Response) => res.headers.getSetCookie().find(value => value.startsWith("twin_sid="))?.split(";")[0] ?? "";

async function begin(override: Record<string, unknown> = {}) {
  const res = await run(get("start?next=https://elsewhere.example"));
  expect(res.status).toBe(303);
  const u = new URL(res.headers.get("location")!);
  expect(u.origin + u.pathname).toBe(issuer + "/buyer/authorize");
  expect(u.searchParams.get("aud")).toBe(audience);
  const proof = res.headers.get("set-cookie")!.split(";")[0];
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({ v: 1, aud: audience, buyerId: "12", email,
    challenge: u.searchParams.get("challenge"), jti: nonce(), iat: now, exp: now + 60, ...override })).toString("base64url");
  const ticket = payload + "." + hmac("buyer-portal:v1:handoff\n" + payload);
  return { proof, ticket, finish: (browser = "") => run(post("return", [proof, browser].filter(Boolean).join("; "), ticket)) };
}

test("capability proof is audience-bound; flag-off, shared platform, or missing installation trust is unavailable", async () => {
  const n = nonce();
  const res = await run(get("capability?nonce=" + n));
  expect(await res.json()).toEqual({ proof: hmac(`buyer-portal:v1:capability\n${n}\n${audience}`) });
  expect((await run(get("capability?nonce=x"))).status).toBe(400);
  const alias = new Request("https://alias.example" + base + "start");
  expect((await run(alias)).status).toBe(404);
  for (const field of ["UNIFIED_BUYER_PORTAL", "SINGLE_AGENCY", "SUPPORT_CALL_TOKEN", "SUPPORT_SYNC_TOKEN", "SUPPORT_SYNC_URL"]) {
    const prev = process.env[field]!;
    delete process.env[field];
    expect((await run(get("start"))).status).toBe(404);
    process.env[field] = prev;
  }
  expect(exchanges).toBe(0);
});

test("first visit opens only the verified native owner; racing returns at most one bounded session", async () => {
  const handoff = await begin({ next: "https://elsewhere.example" });
  const [a, b] = await Promise.all([handoff.finish(), handoff.finish()]);
  expect([a.status,b.status].sort()).toEqual([303,403]);
  const success = a.status === 303 ? a : b;
  expect(success.headers.get("location")).toBe("/admin");
  expect(success.headers.getSetCookie().join(" ")).toContain("Max-Age=900");
  const ctx = await sessionFrom(get("settings", authCookie(success)));
  expect(ctx).toMatchObject({ user: { id: ids.owner, platformAdmin: false }, org: { id: org }, role: "owner", viaBuyerPortal: true });
  expect((await sql`select token_hash from sessions where buyer_portal and not first_login
    and expires_at between now()+interval '14 minutes' and now()+interval '15 minutes'`)).toHaveLength(1);
  const [link] = await sql`select owner_email,buyer_id from buyer_portal_link`;
  expect({ ...link }).toEqual({ owner_email: email, buyer_id: "12" });
  const relay = await run(get("return?redirect=https://elsewhere.example"));
  expect(relay.status).toBe(200);
  expect(relay.headers.get("location")).toBeNull();
  const html = await relay.text();
  expect(html).toContain('method="post" action="/api/buyer-portal/return"');
  expect(html).not.toContain("elsewhere.example");
});

test("signature, signed lifetime, audience and originating browser are required", async () => {
  const now = Math.floor(Date.now() / 1000);
  for (const override of [{ aud: "https://second.agency.example" }, { exp: now - 1 }, { exp: now + 3600 }, { iat: now + 10 }]) {
    expect((await (await begin(override)).finish()).status).toBe(403);
  }
  const flow = await begin();
  expect((await run(post("return", flow.proof, flow.ticket + "a"))).status).toBe(403);
  expect((await run(post("return", "", flow.ticket))).status).toBe(403);
  expect(exchanges).toBe(0);
  expect((await run(post("return", (await begin()).proof, flow.ticket))).status).toBe(403);
  expect(await sql`select 1 from sessions`).toHaveLength(0);
  expect(exchanges).toBe(0);
  expect((await flow.finish()).status).toBe(303);
});

test("revoked buyer, wrong verified email, wrong stable buyer ID and wrong browser account cannot enter", async () => {
  active = false;
  expect((await (await begin()).finish()).status).toBe(403);
  active = true;
  for (const role of ["admin", "member", "customer", "support"] as const) {
    expect((await (await begin({ email: emails[role] })).finish()).status).toBe(403);
  }
  for (const role of ["other", "admin", "member", "customer", "support"] as const) {
    const native = await session(role);
    if (role === "support") await sql`update sessions set support=true where user_id=${ids.support}`;
    expect((await (await begin()).finish(native)).status).toBe(409);
    expect((await run(post("repair", native))).status).toBe(role === "other" ? 200 : 403);
    // An authorized native owner can re-arm only for themselves.
    if (role === "other") expect((await run(post("repair", await session("owner")))).status).toBe(200);
  }
  const viewing = await session("owner");
  await sql`update sessions set view_org_id=${org} where token_hash=${hashToken(viewing.slice("twin_sid=".length))}`;
  expect((await (await begin()).finish(viewing)).status).toBe(409);
  expect((await run(post("unlink", viewing))).status).toBe(403);
  expect((await (await begin()).finish()).status).toBe(303);
  expect((await (await begin({ buyerId: "99" })).finish()).status).toBe(403);
  expect((await (await begin({ email: emails.other })).finish()).status).toBe(403);
});

test("an existing owner session is preserved; lifecycle changes require its own origin and a current owner", async () => {
  const native = "twin_sid=" + await startSession(ids.owner, org, { firstLogin: true });
  const tokenHash = hashToken(native.slice("twin_sid=".length));
  const existing = await sql`select * from sessions where token_hash=${tokenHash}`;
  const logins = await sql`select * from first_logins`;
  const resets = await sql`select * from password_resets`;
  const a = await begin();
  for (const origin of ["https://attacker.example", null]) {
    expect((await run(post("unlink", native, "", origin))).status).toBe(403);
    expect((await run(post("repair", native, "", origin))).status).toBe(403);
    expect((await run(post("return", a.proof, a.ticket, origin))).status).toBe(403);
  }
  expect(exchanges).toBe(0);
  const res = await a.finish(native);
  expect(res.status).toBe(303);
  expect(authCookie(res)).toBe("");
  const fresh = await (await begin()).finish();
  const stale = await begin();
  const portalCookie = authCookie(fresh);
  expect((await run(post("unlink", portalCookie))).status).toBe(200);
  expect(await sessionFrom(get("settings", portalCookie))).toBeNull();
  expect((await (await begin()).finish()).status).toBe(403);
  expect((await run(post("repair", native))).status).toBe(200);
  expect((await stale.finish()).status).toBe(403);
  expect((await (await begin()).finish()).status).toBe(303);
  expect(await sql`select * from sessions where token_hash=${tokenHash}`).toEqual(existing);
  expect(await sql`select * from first_logins`).toEqual(logins);
  expect(await sql`select * from password_resets`).toEqual(resets);
});

test("demotion and transfer deny outstanding handoffs and existing portal sessions", async () => {
  const portal = authCookie(await (await begin()).finish());
  const oldOwner = await begin();
  await sql`update memberships set role='member' where user_id=${ids.owner}`;
  expect(await sessionFrom(get("settings", portal))).toBeNull();
  expect((await oldOwner.finish()).status).toBe(403);
  expect((await (await begin({ email: emails.other })).finish()).status).toBe(403);
  const successor = await session("other");
  expect((await run(post("repair", successor))).status).toBe(200);
  const newFlow = await begin({ email: emails.other });
  expect((await newFlow.finish(successor)).status).toBe(303);
  const [link] = await sql`select user_id from buyer_portal_link`;
  expect({ ...link }).toEqual({ user_id: ids.other });
  const newPortal = authCookie(await (await begin({ email: emails.other })).finish());
  expect((await sessionFrom(get("settings", newPortal)))?.user.id).toBe(ids.other);
  expect(await sessionFrom(get("settings", portal))).toBeNull();
});

test("changing the local owner email or disabling the feature closes portal sessions only", async () => {
  const portal = authCookie(await (await begin()).finish());
  const native = await session("owner");
  delete process.env.UNIFIED_BUYER_PORTAL;
  expect(await sessionFrom(get("settings", portal))).toBeNull();
  expect((await sessionFrom(get("settings", native)))?.user.id).toBe(ids.owner);
  process.env.UNIFIED_BUYER_PORTAL = "1";
  await sql`update users set email='changed@agency.example' where id=${ids.owner}`;
  expect(await sessionFrom(get("settings", portal))).toBeNull();
  expect((await (await begin({ email: "changed@agency.example" })).finish()).status).toBe(403);
  const [table] = await sql`select relrowsecurity from pg_class where oid='buyer_portal_link'::regclass`;
  expect({ ...table }).toEqual({ relrowsecurity: true });
});

test("mixed-case owner mailboxes pair by identity and ambiguous local accounts fail closed", async () => {
  await sql`update users set email=${email.toUpperCase()} where id=${ids.owner}`;
  const portal = authCookie(await (await begin()).finish());
  await sql`update users set email='Owner@Agency.Example' where id=${ids.owner}`;
  expect((await sessionFrom(get("settings", portal)))?.user.id).toBe(ids.owner);
  expect((await (await begin()).finish(portal)).status).toBe(303);
  await sql`update users set email=${email} where id=${ids.other}`;
  expect((await (await begin()).finish()).status).toBe(403);
  expect(await sessionFrom(get("settings", portal))).toBeNull();
  expect((await run(post("repair", await session("other")))).status).toBe(403);
});

test("competing valid first visits from distinct owners create exactly one binding", async () => {
  const [first, second] = await Promise.all([begin(), begin({ email: emails.other, buyerId: "13" })]);
  const [a, b] = await Promise.all([first.finish(), second.finish()]);
  expect([a.status, b.status].sort()).toEqual([303, 403]);
  const [link] = await sql`select user_id, buyer_id from buyer_portal_link`;
  expect({ ...link }).toEqual(a.status === 303 ? { user_id: ids.owner, buyer_id: "12" } : { user_id: ids.other, buyer_id: "13" });
  expect(await sql`select 1 from sessions where buyer_portal`).toHaveLength(1);
});

test("unlink and re-pair while redemption is in flight cannot reopen a stale pairing", async () => {
  const native = await session("owner");
  const flow = await begin();
  const finish = await buyerPortalRoute(post("return", flow.proof, flow.ticket), Object.assign(async () => {
    // The app checked the old generation before it started this network call.
    expect((await run(post("unlink", native))).status).toBe(200);
    expect((await run(post("repair", native))).status).toBe(200);
    return Response.json({ ok: true });
  }, { preconnect: fetch.preconnect }));
  expect(finish.status).toBe(403);
  expect(await sql`select 1 from sessions where buyer_portal`).toHaveLength(0);
  expect((await (await begin()).finish()).status).toBe(303);
});

test("installer outage or a disabled Sage denies new sessions and keeps native login available", async () => {
  const native = await session("owner");
  for (const status of [0, 404, 503]) {
    const flow = await begin();
    const res = await buyerPortalRoute(post("return", flow.proof, flow.ticket), Object.assign(async () => {
      if (!status) throw new Error("Fixture installer unavailable");
      return new Response(null, { status });
    }, { preconnect: fetch.preconnect }));
    expect(res.status).toBe(status === 404 ? 403 : 503);
    expect(await res.text()).toContain('href="/login"');
    expect(authCookie(res)).toBe("");
  }
  expect(await sql`select 1 from buyer_portal_link`).toHaveLength(0);
  expect(await sql`select 1 from sessions where buyer_portal`).toHaveLength(0);
  expect((await sessionFrom(get("settings", native)))?.user.id).toBe(ids.owner);
});

test("old session lookup misses active portal rows and still accepts ordinary sessions after migration 036", async () => {
  const portal = authCookie(await (await begin()).finish());
  const native = await session("owner");
  // The previous agency release uses this bare SHA-256 digest and expiry predicate.
  const legacyLookup = (cookie: string) => sql`select user_id from sessions
    where token_hash=${hashToken(cookie.slice("twin_sid=".length))} and expires_at > now()`;
  expect(await legacyLookup(portal)).toHaveLength(0);
  const [oldSession] = await legacyLookup(native);
  expect({ ...oldSession }).toEqual({ user_id: ids.owner });
  const ctx = await sessionFrom(get("settings", portal));
  expect(ctx?.viaBuyerPortal).toBe(true);
  await signOut(ctx);
  expect(await sessionFrom(get("settings", portal))).toBeNull();
  expect(await legacyLookup(native)).toHaveLength(1);
});

const rollbackSource = process.env.AGENCY_ROLLBACK_BASELINE;
test.skipIf(!rollbackSource)("the previous release can migrate, authenticate and issue native sessions on the pilot database", async () => {
  const portal = authCookie(await (await begin()).finish());
  const native = await session("owner");
  // Use the old checkout's migration directory, SQL pool and authentication
  // code against the very same scratch database, with a live portal row.
  const oldDb = await import(resolve(rollbackSource!, "server/db.ts")) as typeof import("./db");
  try {
    const old = await import(resolve(rollbackSource!, "server/accounts.ts"));
    expect("buyerPortalSessionPrefix" in old).toBe(false);
    delete process.env.UNIFIED_BUYER_PORTAL;
    await oldDb.migrate();
    expect(await old.sessionFrom(get("settings", portal))).toBeNull();
    expect((await old.sessionFrom(get("settings", native)))?.user.id).toBe(ids.owner);
    const fromOld = "twin_sid=" + await old.startSession(ids.owner, org);
    expect((await old.sessionFrom(get("settings", fromOld)))?.user.id).toBe(ids.owner);
    expect((await sessionFrom(get("settings", fromOld)))?.user.id).toBe(ids.owner);
    expect(await sql`select 1 from buyer_portal_link`).toHaveLength(1);
    expect(await sql`select 1 from sessions where buyer_portal and expires_at > now()`).toHaveLength(1);
  } finally {
    process.env.UNIFIED_BUYER_PORTAL = "1";
    if (oldDb.sql !== sql) await oldDb.sql.close();
  }
}, 15_000);

test("Sage revocation denies new visits while an issued agency session lasts only until its original expiry", async () => {
  const iat = Math.floor(Date.now() / 1000) - 30;
  const portal = authCookie(await (await begin({ iat, exp: iat + 60 })).finish());
  const [row] = await sql`select expires_at <= to_timestamp(${iat + 900}) as bounded from sessions where buyer_portal`;
  expect({ ...row }).toEqual({ bounded: true });
  active = false;
  expect((await (await begin()).finish(portal)).status).toBe(403);
  expect((await sessionFrom(get("settings", portal)))?.user.id).toBe(ids.owner);
  await sql`update sessions set expires_at = now() - interval '1 second' where buyer_portal`;
  expect(await sessionFrom(get("settings", portal))).toBeNull();
});

test("Sage email sign-in through the real handoff and native agency session", async () => {
  const { verifyPortalJourney } = await import("./buyerPortalFlow.fixture");
  await verifyPortalJourney(email, ids.owner, org);
}, 15_000);

test("a fictional agency customer can recover their native password with the buyer portal enabled", async () => {
  requireFixtureDatabase();
  const { startFixtureSmtp } = await import("../download-site/test/fixture-smtp");
  const { hashPassword } = await import("./accounts");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { createServer } = await import("node:net");
  const { once } = await import("node:events");
  const { smtp, mails } = startFixtureSmtp();
  const dir = mkdtempSync(resolve(tmpdir(), "agency-native-recovery-"));
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const addr = listener.address();
  if (!addr || typeof addr === "string") throw new Error("No fixture port");
  const port = addr.port;
  await new Promise<void>(resolve => listener.close(() => resolve()));
  const http = "http://127.0.0.1:" + port;
  // The public HTTPS address is used in the email; API requests use the same
  // host and port on the fixture's loopback HTTP backend (as behind TLS termination).
  const publicUrl = "https://127.0.0.1:" + port;
  const oldPassword = "Fictional-initial-password-2026";
  const newPassword = "Fictional-recovered-password-2026";
  const customerId = ids.customer;
  const clientId = crypto.randomUUID();
  const env = {
    PATH: process.env.PATH, DATABASE_URL: process.env.DATABASE_URL,
    NODE_ENV: "test", API_PORT: String(port), HOST: "127.0.0.1", SINGLE_AGENCY: "1",
    UNIFIED_BUYER_PORTAL: "1", PUBLIC_URL: publicUrl, SUPPORT_SYNC_URL: "https://127.0.0.1:1/api/sync",
    SUPPORT_SYNC_TOKEN: syncKey, SUPPORT_CALL_TOKEN: callKey,
    MAILBOX_KEY: Buffer.alloc(32, 7).toString("base64"),
    SMTP_URL: `smtp://127.0.0.1:${smtp.port}`, MAIL_FROM: "recovery@fixture.example",
    LEGACY_DATA_DIR: dir, E2E_FAKE_PROVIDER: "1",
  };
  let stop: (() => Promise<void>) | undefined;
  try {
    await sql`update users set password_hash=${await hashPassword(oldPassword)}, password_unset=false where id=${customerId}`;
    await sql`insert into clients (id, org_id, data, created_at, updated_at)
      values (${clientId}, ${org}, ${{ settings: { businessName: "Fictional customer shop" } } as any}, now(), now())`;
    await sql`insert into client_access (user_id, client_id, role) values (${customerId}, ${clientId}, 'manager')`;
    // Launch the production HTTP server without inherited vendor or mail settings.
    const p = Bun.spawn([process.execPath, resolve(import.meta.dir, "index.ts")], {
      cwd: dir, env, stdout: "ignore", stderr: "inherit",
    });
    stop = async () => { p.kill(); await p.exited; };
    let healthy = false;
    for (let i = 0; i < 120 && p.exitCode === null; i++) {
      try {
        if ((await fetch(http + "/api/health", { signal: AbortSignal.timeout(500) })).ok) {
          healthy = true; break;
        }
      } catch {}
      await Bun.sleep(250);
    }
    expect(healthy).toBe(true);
    const call = async (method: string, path: string, body?: unknown, cookie = "") => {
      const res = await fetch(http + path, {
        method, headers: { origin: publicUrl, "Content-Type": "application/json", ...(cookie ? { cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual",
      });
      return { status: res.status, json: await res.json() as any, cookie: authCookie(res) };
    };
    expect((await call("GET", "/api/buyer-portal/capability?nonce=" + nonce())).status).toBe(200);
    const checkCustomer = async (cookie: string) => {
      expect(cookie.startsWith("twin_sid=")).toBe(true);
      const me = await call("GET", "/api/session", undefined, cookie);
      expect(me.status).toBe(200);
      expect(me.json).toMatchObject({
        signedIn: true, user: { id: customerId, email: emails.customer, platformAdmin: false },
        org: { id: org }, role: "customer", home: "/app", access: [{ clientId, role: "manager" }],
      });
      expect(me.json.viaBuyerPortal).toBeUndefined();
    };
    const initial = await call("POST", "/api/login", { email: emails.customer, password: oldPassword });
    expect(initial.status).toBe(200);
    await checkCustomer(initial.cookie);
    expect((await call("POST", "/api/logout", {}, initial.cookie)).status).toBe(200);
    const requested = await call("POST", "/api/password-reset", { email: emails.customer });
    expect(requested.status).toBe(200);
    expect(requested.json).toEqual({ ok: true, emailsSetUp: true });
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe(emails.customer);
    const url = mails[0].data.match(/https:\/\/127\.0\.0\.1:\d+\/reset\/[A-Za-z0-9_-]{20,100}/)?.[0];
    if (!url) throw new Error("Recovery email did not contain its normal reset link");
    const resetLink = new URL(url);
    expect(resetLink.origin).toBe(publicUrl);
    const reset = await call("POST", "/api/password-reset/" + resetLink.pathname.split("/").at(-1), { password: newPassword });
    expect(reset.status).toBe(200);
    await checkCustomer(reset.cookie);
    expect((await call("POST", "/api/logout", {}, reset.cookie)).status).toBe(200);
    const signedIn = await call("POST", "/api/login", { email: emails.customer, password: newPassword });
    expect(signedIn.status).toBe(200);
    await checkCustomer(signedIn.cookie);
    expect(mails).toHaveLength(1);
  } finally {
    if (stop) await stop();
    smtp.stop(true);
    await sql`delete from client_access where client_id=${clientId}`;
    await sql`delete from clients where id=${clientId}`;
    await sql`update users set password_hash='fixture', password_unset=true where id=${customerId}`;
    rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);
