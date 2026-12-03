// The hosted site: one small Bun process + SQLite. Pages are rendered in pages.ts and
// wizard.ts; static files come from a fixed in-memory list (no URL path reaches the disk).
//   GET  /                          overview + "Open my setup" box
//   GET/POST /start/<code>          a generic onboarding link: name + email, then their own private /setup/<code> (genericlink.ts)
//   POST /go                        code box -> /setup/<code>
//   GET  /setup/<code>[?step=x]     the buyer's setup wizard (the old /download/<code> redirects here)
//   GET  /setup/<code>/status       JSON for live progress (wizard.js)
//   POST /setup/<code>/a/<action>   every wizard form (same-origin + per-session CSRF token)
//   POST /setup/<code>/chat         "Need help?" question (JSON; same checks; only when OPENROUTER_API_KEY is set)
//   POST /chat                      the same from the public /guide page (same-origin only; no code, so no setup context)
//   POST /api/sync                  the buyer's app sends its health snapshot (Bearer sync token; sync.ts)
//   POST /api/tickets               a help ticket from the agency's app; GET /api/tickets/updates: our replies (Bearer sync token; tickets.ts)
//   GET  /api/tls-allowed?domain=X  Caddy only: 200 for a host registered to a buyer (hosts.ts); a buyer's own domain serves their wizard at /
//   GET  /api/releases/latest       the newest app release, for an app updating itself (Bearer sync token; releases.ts)
//   GET  /api/releases/bundle/<v>   its source, only with a signed address that runs out in 10 minutes
//   GET  /guide /styles.css /favicon.svg /wizard.js /chat.js /chat.css /healthz
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inviteExpired } from "./invite-renewal";
import { newTwinFormSession, twinInlineRequest, twinInlineResponse, verifyTwinForm, type TwinInline } from "./twin-inline-setup";
import { ANY_MOCK, CODE_RE, CONFIG, db, extractCode, findBuyer, productionGuard, siteUrlWarnings, type Buyer } from "./lib";
import { loadContent } from "./content";
import { chatEnabled, chatReply, parseChatBody } from "./chat";
import { badCodePage, demoOfflinePage, forbiddenPage, guidePage, homePage, limitedPage, notFoundPage, oauthLostPage, revokedPage } from "./pages";
import { actions, allow, appUrlOf, canView, firstOpen, startTicker } from "./setup";
import { STEPS, csrfOk, getSetup, logRead, newSessionId, redact, secretValues, siteKey, updateSetup, type SetupData, type StepId, isOptional } from "./store";
import { noteStepError } from "./wizhelp";
import { statusRev, wizardPage } from "./wizard";
import { dashboardPreview } from "./dashboard-preview";
import { adminRoute } from "./admin-web";
import { sageBuyerPortalEnabled } from "./buyer-portal-eligibility";
import { readBody } from "./form-body";
import { launchPreviewRoute } from "./launch-preview";
import { buyerPortalRoute } from "./buyer-portal";
import { twinProvision } from "./twin-portal";
import { expiredPage, inactivePage, startRoute } from "./genericlink";
import { ticketsApi } from "./tickets";
import { brokerApi } from "./broker";
import { domainLinkApi } from "./domainlink";
import { MAX_SYNC_BODY, bearerOf, buyerBySyncToken, ownerResetLink, receive } from "./sync";
import { checkedAppSource, bundleSignatureOk, latestRelease, packageOf, signBundleUrl, sourceDownload, sourceUrlFor } from "./releases";
import { startAlerts } from "./alerts";
import { DEMO, DEMO_KEY, DemoOffline, demoBuyer, demoDashboard } from "./demo";
import { publicOfferRoute } from "./public-offer";
import { serveOwnHost, tlsAllowedResponse } from "./hosts";
import { consumeState, exchangeCode, isProvider, markStateUsed, mockOAuthRoute, oauthEnabled, oauthStart, readBrowserCookie, type OAuthProvider } from "./oauth";
import { oauthComplete, oauthGuard, OAUTH_STEP } from "./setup";

if ((process.env.PREVIEW_JUMP || "").trim() === "1" && !ANY_MOCK) {
  console.error("PREVIEW_JUMP=1 is for test sites only and needs a MOCK_* switch on too. Refusing to start.");
  process.exit(1);
}
{ const g = productionGuard(); if (g) { console.error(g); process.exit(1); } }
for (const w of siteUrlWarnings()) console.warn(`WARNING: ${w}`);
db(); // create tables / folders on start
try { siteKey(); } catch (e) { console.error((e as Error).message); process.exit(1); }
const content = loadContent();
console.log(`content: ${[...content.values()].filter((h) => !h.placeholder).length} provider how-tos loaded (${[...content.values()].filter((h) => h.placeholder).length} placeholders)`);
{ const missing = [...content.values()].filter((h) => h.placeholder).map((h) => h.id); if (missing.length && !ANY_MOCK) console.warn(`WARNING: no how-to file for ${missing.join(", ")} (short built-in text is shown). Copy handoff-content/providers into download-site/content/providers before building.`); }

const ASSETS: Record<string, { body: Uint8Array; type: string }> = {
  "/twin-setup.css": { body: readFileSync(join(import.meta.dir, "public/twin-setup.css")), type: "text/css; charset=utf-8" },
  "/twin-setup.js": { body: readFileSync(join(import.meta.dir, "public/twin-setup.js")), type: "text/javascript; charset=utf-8" },
  "/styles.css": { body: readFileSync(join(import.meta.dir, "public/styles.css")), type: "text/css; charset=utf-8" },
  "/favicon.svg": { body: readFileSync(join(import.meta.dir, "public/favicon.svg")), type: "image/svg+xml" },
  "/dashboard-preview.js": { body: readFileSync(join(import.meta.dir, "public/dashboard-preview.js")), type: "text/javascript; charset=utf-8" },
  "/wizard.js": { body: readFileSync(join(import.meta.dir, "public/wizard.js")), type: "text/javascript; charset=utf-8" },
  "/chat.js": { body: readFileSync(join(import.meta.dir, "public/chat.js")), type: "text/javascript; charset=utf-8" },
  "/chat.css": { body: readFileSync(join(import.meta.dir, "public/chat.css")), type: "text/css; charset=utf-8" },
  "/admin-live.js": { body: readFileSync(join(import.meta.dir, "public/admin-live.js")), type: "text/javascript; charset=utf-8" },
  "/admin.css": { body: readFileSync(join(import.meta.dir, "public/admin.css")), type: "text/css; charset=utf-8" },
  "/tickets.css": { body: readFileSync(join(import.meta.dir, "public/tickets.css")), type: "text/css; charset=utf-8" },
  "/wizard.css": { body: readFileSync(join(import.meta.dir, "public/wizard.css")), type: "text/css; charset=utf-8" },
};
for (const w of [400, 500, 600, 700]) ASSETS[`/fonts/inter-latin-${w}-normal.woff2`] = { body: readFileSync(join(import.meta.dir, `public/fonts/inter-latin-${w}-normal.woff2`)), type: "font/woff2" };

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; media-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  // Setup links carry the code: never send it to other sites. (Not "no-referrer": that makes
  // browsers send "Origin: null" on our own form posts, which the CSRF check needs.)
  "Referrer-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow",
};
const respond = (body: BodyInit | null, status = 200, headers: Record<string, string> = {}) => new Response(body, { status, headers: { ...SECURITY_HEADERS, ...headers } });
const html = (body: string, status = 200, extra: Record<string, string> = {}) => respond(body, status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...extra });
const redirect = (to: string, extra: Record<string, string> = {}) => respond(null, 303, { Location: to, "Cache-Control": "no-store", ...extra });

// ---------------- rate limits per IP ----------------
const SITE_ORIGIN = new URL(CONFIG.siteUrl).origin;
const SECURE = SITE_ORIGIN.startsWith("https:");
function clientIp(req: Request, server: Bun.Server<unknown>): string {
  if (CONFIG.trustProxy) {
    const last = req.headers.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean).pop();
    if (last) return last;
  }
  return server.requestIP(req)?.address || "unknown";
}
const tooMany = (retry: number) => html(limitedPage(retry), 429, { "Retry-After": String(retry) });

// ---------------- sessions + CSRF ----------------
function cookie(req: Request, name: string) {
  const m = (req.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${name}=([A-Za-z0-9_-]{16,64})`));
  return m ? m[1] : null;
}
function session(req: Request, inline?: TwinInline): { sid: string; set?: string } {
  if (inline) return { sid: inline.formSession = newTwinFormSession() };
  const sid = cookie(req, "ws");
  if (sid) return { sid };
  const n = newSessionId();
  return { sid: n, set: `ws=${n}; Path=/setup/; HttpOnly; SameSite=Lax${SECURE ? "; Secure" : ""}; Max-Age=2592000` };
}
/**
 * POSTs must come from our own pages. "Our origin" is SITE_URL, or the address the browser
 * actually used: the Host header, or X-Forwarded-Host + X-Forwarded-Proto from a proxy or
 * tunnel in front of us. A browser on another site can't set any of those to our name, and
 * every POST also needs the session's CSRF token, so this stays safe when SITE_URL is wrong.
 */
const first = (v: string | null) => (v || "").split(",")[0].trim().toLowerCase();
function ownOrigins(req: Request): string[] {
  const out = [SITE_ORIGIN];
  const proto = new URL(req.url).protocol.replace(":", "");
  const fproto = first(req.headers.get("x-forwarded-proto"));
  const protos = [...new Set([proto, fproto === "http" || fproto === "https" ? fproto : "", req.headers.get("cf-visitor")?.includes('"https"') ? "https" : ""].filter(Boolean))];
  for (const h of [first(req.headers.get("x-forwarded-host")), first(req.headers.get("host"))]) {
    if (!h || !/^[a-z0-9.-]+(:\d{1,5})?$|^\[[0-9a-f:.]+\](:\d{1,5})?$/.test(h)) continue;
    for (const p of protos) {
      out.push(`${p}://${h}`);
      // Default ports never appear in an Origin header.
      out.push(`${p}://${h.replace(p === "https" ? /:443$/ : /:80$/, "")}`);
    }
  }
  return out;
}
let warnedOrigin = false;
function sameOrigin(req: Request): boolean {
  const allowed = ownOrigins(req);
  const o = req.headers.get("origin");
  let got = "";
  if (o && o !== "null") got = o.toLowerCase();
  else {
    const sfs = req.headers.get("sec-fetch-site");
    if (sfs) return sfs === "same-origin";
    const ref = req.headers.get("referer");
    try { got = ref ? new URL(ref).origin.toLowerCase() : ""; } catch { got = ""; }
  }
  if (!got || !allowed.includes(got)) return false;
  if (got !== SITE_ORIGIN && !warnedOrigin) {
    warnedOrigin = true;
    console.warn(`WARNING: a form was posted from ${got}, but SITE_URL is ${SITE_ORIGIN}. Accepted it (same host). Set SITE_URL to the public address: setup links and new servers use it.`);
  }
  return true;
}

async function readForm(req: Request, maxBytes = (DEMO ? 400 : 48) * 1024): Promise<Record<string, string> | null> {
  if (!(req.headers.get("content-type") || "").startsWith("application/x-www-form-urlencoded")) return {};
  const text = await readBody(req, "application/x-www-form-urlencoded", maxBytes);
  if (text === null) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(text)) if (!(k in out)) out[k] = v;
  return out;
}

function lookupBuyer(code: string, ip: string): { buyer?: Buyer; error?: Response } {
  const b = CODE_RE.test(code) ? findBuyer(code) : null;
  if (!b) {
    const retry = allow(`bad:${ip}`, CONFIG.lookupsPerMinute, 60_000);
    return { error: retry ? tooMany(retry) : html(badCodePage(), 404) };
  }
  if (b.revoked_at) return { error: html(b.style === "neutral" ? inactivePage("neutral") : revokedPage(), 410) };
  if (inviteExpired(b)) return { error: html(expiredPage(), 410) };
  return { buyer: b };
}

/**
 * Where a form that moved the buyer on sends them. `moved` is where nextStep() put them (the first step still to do), `view` the step the
 * form was on. Someone who went Back and presses Continue gets the very next step, not a jump to the end; the usual forward case lands on
 * the plain link (their saved step). Always a step they're allowed to see.
 */
function landing(code: string, view: string, at: StepId, moved: StepId): string {
  let dest: StepId = moved;
  if (STEPS.includes(view as StepId) && !isOptional(view as StepId)) {
    const next = STEPS.slice(STEPS.indexOf(view as StepId) + 1).find((id) => !isOptional(id));
    if (next && STEPS.indexOf(next) < STEPS.indexOf(moved)) dest = next;
  }
  return dest === at ? `/setup/${code}` : `/setup/${code}?step=${dest}`;
}

const SETUP = /^\/setup\/([^/]*)\/?$/;
const STATUS = /^\/setup\/([^/]*)\/status$/;
const CHAT = /^\/setup\/([^/]*)\/chat$/;
const ACTION = /^\/setup\/([^/]*)\/a\/([a-z-]{2,40})$/;
const OLD = /^\/download\/([^/]*)(?:\/.*)?$/;

async function handle(req: Request, srv: Bun.Server<unknown>, inline?: TwinInline): Promise<Response> {
  const url = new URL(req.url);
  const path = inline?.path || url.pathname;
  const method = req.method;
  const isGet = method === "GET" || method === "HEAD";

  // Caddy asks here before getting a certificate for a buyer's own domain (internal only), then their own domain serves their wizard (hosts.ts).
  if (path === "/api/tls-allowed") return tlsAllowedResponse(req, url);
  const publicOffer = publicOfferRoute(req, url);
  if (publicOffer) return publicOffer;
  const own = inline ? null : await serveOwnHost(req, (r) => handle(r, srv));
  if (own) return own;

  if (isGet && path === "/") return html(homePage());
  if (isGet && path === "/guide") return html(guidePage(), 200, { "Cache-Control": "public, max-age=300" });
  if (isGet && path === "/healthz") return respond("ok", 200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
  if (isGet && path === "/robots.txt") return respond("User-agent: *\nDisallow: /\n", 200, { "Content-Type": "text/plain" });
  if (isGet && ASSETS[path]) return respond(ASSETS[path].body, 200, { "Content-Type": ASSETS[path].type, "Cache-Control": "public, max-age=300" });

  const ip = clientIp(req, srv);
  const r0 = allow(`ip:${ip}`, CONFIG.requestsPerMinute, 60_000);
  if (r0) return tooMany(r0);

  if (sageBuyerPortalEnabled() && (path === "/launch-preview" || path.startsWith("/launch-preview/"))) return launchPreviewRoute(req, path)!;

  if (path === "/buyer" || path.startsWith("/buyer/")) {
    const portal = await buyerPortalRoute(req, ip);
    if (portal) return portal;
  }

  // Twin portal: one-use owner-authorized private setup preparation.
  if (path === "/api/twin/provision") {
    const wait = allow(`twin-provision:${ip}`, 60, 60_000);
    if (wait) return tooMany(wait);
    return twinProvision(req);
  }

  // ---- "Login with Railway / Telnyx / OpenRouter" (oauth.ts). The fakes only answer when MOCK_OAUTH=1. ----
  if (path.startsWith("/__mock/oauth/")) { const r = await mockOAuthRoute(req, url); if (r) return r; return html(notFoundPage(), 404); }
  const os = isGet && path.match(/^\/setup\/([^/]*)\/oauth\/([a-z]+)$/);
  if (os) {
    const r = lookupBuyer(os[1], ip);
    if (r.error) return r.error;
    const b = r.buyer!;
    if (!isProvider(os[2]) || !oauthEnabled(os[2])) return html(notFoundPage(), 404);
    const p: OAuthProvider = os[2];
    const wait = allow(`oauthstart:${b.id}`, 20, 10 * 60_000);
    if (wait) return tooMany(wait);
    const step = OAUTH_STEP[p];
    if (oauthGuard(b, p)) return redirect(`/setup/${os[1]}`);
    try {
      const o = await oauthStart(b.id, p);
      return redirect(o.url, { "Set-Cookie": o.cookie });
    } catch (e) {
      console.error(`[oauth] start ${p}: ${(e as Error)?.message || "error"}`);
      updateSetup(b.id, (s) => { s.flash = { kind: "err", text: "That sign-in isn't available just now. Paste a key instead." }; });
      return redirect(`/setup/${os[1]}?step=${step}`);
    }
  }
  const oc = isGet && path.match(/^\/oauth\/([a-z]+)\/callback$/);
  if (oc) {
    if (!isProvider(oc[1])) return html(notFoundPage(), 404);
    const p: OAuthProvider = oc[1];
    const wait = allow(`oauthcb:${ip}`, 30, 10 * 60_000);
    if (wait) return tooMany(wait);
    // OpenRouter's callback carries our state as ?s= (we put it in the callback address); the cookie alone is only a fallback.
    const c = consumeState(p, url.searchParams.get("state") || (p === "openrouter" ? url.searchParams.get("s") : "") || "", readBrowserCookie(req));
    const clear = { "Set-Cookie": "ob=; Path=/oauth; HttpOnly; Max-Age=0" };
    if (!c.ok) return html(oauthLostPage(), 400, clear);
    const b = db().query("SELECT * FROM buyers WHERE id = ?").get(c.buyerId) as Buyer | null;
    if (!b || b.revoked_at) return html(badCodePage(), 404, clear);
    if (inviteExpired(b)) return html(expiredPage(), 410, clear);
    const step = OAUTH_STEP[p];
    const back = `/setup/${b.code}?step=${step}`;
    let flash: SetupData["flash"] | null = null;
    updateSetup(b.id, (s) => { delete s.moved; });
    if (url.searchParams.get("error") || !url.searchParams.get("code")) { if (c.key) markStateUsed(c.key); flash = { kind: "err", text: "Sign-in was cancelled. Try again, or paste a key instead." }; }
    else {
      try { const tokens = await exchangeCode(p, url.searchParams.get("code")!, c.verifier); if (c.key) markStateUsed(c.key); flash = await oauthComplete(b, p, tokens); }
      catch (e) { console.error(`[oauth] ${p}: ${(e as Error)?.message || "error"}`); flash = { kind: "err", text: "That sign-in didn't work. Try again, or paste a key instead." }; }
    }
    // On to the next step when the sign-in finished this one (even if they had been sent Back to it); else back to the same step with the message.
    const now0 = getSetup(b.id);
    const moved = now0.moved;
    updateSetup(b.id, (s) => { if (flash) s.flash = flash; delete s.moved; });
    return redirect(moved ? landing(b.code, step, now0.step, moved) : back, clear);
  }

  // ---- the Done screen's "Download your full source code": the source of the version this buyer's agency runs ----
  const srcm = isGet && path.match(/^\/setup\/([^/]*)\/source$/);
  if (srcm && CODE_RE.test(srcm[1])) {
    const r = lookupBuyer(srcm[1], ip);
    if (r.error) return r.error;
    const v = getSetup(r.buyer!.id).attemptVersion || "";
    if (!v || !packageOf(v)) return html(notFoundPage(), 404);
    return redirect(sourceUrlFor(r.buyer!.id, v));
  }

  // ---- team demo: a fresh start link, and the door into the real dashboard ----
  if (DEMO && isGet && DEMO_KEY && path === `/demo/${DEMO_KEY}`) return redirect(`/setup/${demoBuyer()}`);
  // The door into the demo dashboard: the global team demo, or a demo buyer once their install has finished.
  const dm = isGet && path.match(/^\/setup\/([^/]*)\/open$/);
  if (dm && (DEMO || CODE_RE.test(dm[1]))) {
    const r = lookupBuyer(dm[1], ip);
    if (r.error) return r.error;
    const b = r.buyer!;
    if (!DEMO && b.demo !== 1) return html(notFoundPage(), 404);
    const s = getSetup(b.id);
    if (!s.brand || (b.demo === 1 && s.phase !== "done")) return redirect(`/setup/${dm[1]}`);
    try {
      return redirect(await demoDashboard(b.demo === 1 ? b.code : String(b.id), s.brand.productName, s.brand.ownerEmail, s.brand.logo, s.brand.colour));
    } catch (e) {
      if (e instanceof DemoOffline) return html(demoOfflinePage(`/setup/${dm[1]}`), 503);
      throw e;
    }
  }

  // ---- the shared Google / Microsoft sign-in for agencies (broker.ts). Answers 404 unless OAUTH_BROKER=1. ----
  if (path.startsWith("/api/broker/") || path.startsWith("/oauth/broker/")) { const r = await brokerApi(req, url, ip, allow); if (r) return respond(r.body, r.status, Object.fromEntries(r.headers)); }

  // ---- "Change domain" from the agency's own dashboard (domainlink.ts): a short-lived way to its domain form ----
  if (path === "/api/domain-link" || path === "/api/domain-link/open") { const r = await domainLinkApi(req, url, ip, allow); return respond(r.body, r.status, Object.fromEntries(r.headers)); }

  // ---- the buyer's app reporting its health: counts only, token auth, rate-limited ----
  if (path === "/api/sync") {
    const json = (o: unknown, status = 200, h: Record<string, string> = {}) => respond(JSON.stringify(o), status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...h });
    if (method !== "POST") return json({ error: "POST only" }, 405, { Allow: "POST" });
    const tok = bearerOf(req);
    const buyerId = buyerBySyncToken(tok);
    if (buyerId == null) {
      const retry = allow(`syncbad:${ip}`, 30, 10 * 60_000);
      return retry ? json({ error: "too many tries" }, 429, { "Retry-After": String(retry) }) : json({ error: "unauthorised" }, 401);
    }
    const retry = allow(`sync:${buyerId}`, 20, 15 * 60_000);
    if (retry) return json({ error: "too many requests" }, 429, { "Retry-After": String(retry) });
    if (Number(req.headers.get("content-length") || 0) > MAX_SYNC_BODY) return json({ error: "too large" }, 413);
    const r = receive(tok, (await req.text()).slice(0, MAX_SYNC_BODY + 1));
    return json(r.body, r.status);
  }

  // ---- the app's help tickets, and our replies back (Bearer sync token; tickets.ts) ----
  if (path === "/api/tickets" || path === "/api/tickets/updates") { const r = (await ticketsApi(req, url, ip))!; return respond(r.body, r.status, Object.fromEntries(r.headers)); }

  // ---- an app updating itself (the buyer's Settings, "Updates"): what's newest, and the bundle by a signed address ----
  if (path === "/api/releases/latest" || path.startsWith("/api/releases/bundle/") || path === "/api/releases/source-link" || path.startsWith("/api/releases/source/")) {
    const json = (o: unknown, status = 200, h: Record<string, string> = {}) => respond(JSON.stringify(o), status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...h });
    if (!isGet) return json({ error: "GET only" }, 405, { Allow: "GET" });
    if (path === "/api/releases/latest") {
      const buyerId = buyerBySyncToken(bearerOf(req));
      if (buyerId == null) {
        const retry = allow(`relbad:${ip}`, 30, 10 * 60_000);
        return retry ? json({ error: "too many tries" }, 429, { "Retry-After": String(retry) }) : json({ error: "unauthorised" }, 401);
      }
      const retry = allow(`rel:${buyerId}`, 30, 60 * 60_000);
      if (retry) return json({ error: "too many requests" }, 429, { "Retry-After": String(retry) });
      const rel = await latestRelease();
      if (!rel) return json({ error: "no release" }, 404);
      const signed = signBundleUrl(buyerId, rel.version);
      return json({ version: rel.version, notes: rel.notes, sha256: rel.sha256, size: rel.size, bundleUrl: signed.url, expiresAt: signed.expiresAt });
    }
    // "Download your full source code" from the app's Settings: the app asks (with its sync token) for a link to the
    // source of the version it runs. The link is the same short-lived signed address as an update's.
    if (path === "/api/releases/source-link") {
      const buyerId = buyerBySyncToken(bearerOf(req));
      if (buyerId == null) {
        const retry = allow(`relbad:${ip}`, 30, 10 * 60_000);
        return retry ? json({ error: "too many tries" }, 429, { "Retry-After": String(retry) }) : json({ error: "unauthorised" }, 401);
      }
      const retry = allow(`rel:${buyerId}`, 30, 60 * 60_000);
      if (retry) return json({ error: "too many requests" }, 429, { "Retry-After": String(retry) });
      const v = (url.searchParams.get("version") || "").slice(0, 40);
      if (!/^[A-Za-z0-9._+-]{1,40}$/.test(v) || !packageOf(v)) return json({ error: "not available" }, 404);
      return json({ version: v, url: sourceUrlFor(buyerId, v) });
    }
    const sm = path.match(/^\/api\/releases\/source\/([A-Za-z0-9._+-]{1,40})$/);
    if (sm) {
      const sBuyer = Number(url.searchParams.get("b"));
      const retry = allow(`relbundle:${ip}`, 20, 60 * 60_000);
      if (retry) return json({ error: "too many requests" }, 429, { "Retry-After": String(retry) });
      if (!Number.isInteger(sBuyer) || !bundleSignatureOk(sBuyer, sm[1], url.searchParams.get("exp") || "", url.searchParams.get("sig") || "", Date.now(), "source")) return json({ error: "expired or invalid" }, 403);
      const sb = db().query("SELECT revoked_at FROM buyers WHERE id = ?").get(sBuyer) as { revoked_at: string | null } | null;
      if (!sb || sb.revoked_at || !packageOf(sm[1])) return json({ error: "not found" }, 404);
      try {
        const src = await sourceDownload(sm[1]);
        console.log(`[release] buyer ${sBuyer} downloaded the source of ${sm[1]}`);
        return respond(src.bytes, 200, { "Content-Type": "application/gzip", "Cache-Control": "no-store", "Content-Disposition": `attachment; filename="${src.filename}"` });
      } catch (e) {
        return json({ error: (e as Error).message }, 503);
      }
    }
    const bm = path.match(/^\/api\/releases\/bundle\/([A-Za-z0-9._+-]{1,40})$/);
    const buyerId = Number(url.searchParams.get("b"));
    const retry = allow(`relbundle:${ip}`, 20, 60 * 60_000);
    if (retry) return json({ error: "too many requests" }, 429, { "Retry-After": String(retry) });
    if (!bm || !Number.isInteger(buyerId) || !bundleSignatureOk(buyerId, bm[1], url.searchParams.get("exp") || "", url.searchParams.get("sig") || "")) return json({ error: "expired or invalid" }, 403);
    const buyer = db().query("SELECT revoked_at FROM buyers WHERE id = ?").get(buyerId) as { revoked_at: string | null } | null;
    const rel = await latestRelease();
    if (!buyer || buyer.revoked_at || !rel || rel.version !== bm[1]) return json({ error: "not found" }, 404);
    console.log(`[release] buyer ${buyerId} downloaded ${rel.version}`);
    let bundle: Uint8Array;
    try { bundle = await checkedAppSource(); } catch (e) { return json({ error: (e as Error).message }, 503); }
    return respond(bundle, 200, { "Content-Type": "application/gzip", "Cache-Control": "no-store", "Content-Disposition": `attachment; filename="app-${rel.version}.tgz"` });
  }

  // ---- our admin dashboard ----
  if (path === "/admin" || path.startsWith("/admin/")) return adminRoute(req, url, { ip, sameOrigin, readForm, html, redirect });

  let m: RegExpMatchArray | null;

  // ---- a generic onboarding link: anyone with it can start their own agency (genericlink.ts) ----
  const sm = path.match(/^\/start\/([^/]*)\/?$/);
  if (sm) {
    if (!isGet && method !== "POST") return respond("no\n", 405, { Allow: "GET, POST" });
    return startRoute(req, sm[1], { ip, sameOrigin, readForm, html, redirect, secure: SECURE });
  }
  if (path === "/start" || path.startsWith("/start/")) return html(inactivePage(), 404);

  if (path === "/go") {
    if (method !== "POST") return redirect("/#code");
    const raw = (await readForm(req))?.code || "";
    const code = extractCode(raw);
    if (!code || !findBuyer(code)) {
      const retry = allow(`bad:${ip}`, CONFIG.lookupsPerMinute, 60_000);
      if (retry) return tooMany(retry);
      return html(homePage("We couldn't find that code. Check you copied the whole link from your purchase email.", raw.slice(0, 300)), 404);
    }
    return redirect(`/setup/${code}`);
  }

  // ---- the help chat: JSON in, JSON out. Off (404) unless OPENROUTER_API_KEY is set. ----
  const cm = method === "POST" && (path === "/chat" ? [path, ""] : path.match(CHAT));
  if (cm) {
    const json = (o: unknown, status = 200, h: Record<string, string> = {}) => respond(JSON.stringify(o), status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...h });
    if (!chatEnabled()) return json({ error: "Help chat is off." }, 404);
    const code = cm[1];
    let b: Buyer | undefined;
    if (code) {
      const r = lookupBuyer(code, ip);
      if (r.error) return r.error;
      b = r.buyer!;
    }
    if (!(req.headers.get("content-type") || "").startsWith("application/json")) return json({ error: "That didn't look right. Reload the page and try again." }, 415);
    if (Number(req.headers.get("content-length") || 0) > 16 * 1024) return json({ error: "That was too long." }, 413);
    const text = await req.text();
    if (text.length > 16 * 1024) return json({ error: "That was too long." }, 413);
    const body = parseChatBody(text);
    const sid = cookie(req, "ws");
    const valid = inline ? !!verifyTwinForm(code, body.t) : !!sid && csrfOk(sid, code, body.t);
    if (!sameOrigin(req) || (b && !valid)) return json({ error: "Please reload the page and try again." }, 403);
    if (!body.ok) return json({ error: body.error }, 400);
    const wait = (b ? allow(`chat:${b.id}`, 15, 10 * 60_000) : 0) || allow(`chatip:${ip}`, 30, 10 * 60_000) || allow("chat:all", 3000, 24 * 3600_000);
    if (wait) return json({ error: `You've asked a lot in a short time. Please wait ${wait > 90 ? `${Math.ceil(wait / 60)} minutes` : `${wait} seconds`} and try again.` }, 429, { "Retry-After": String(wait) });
    const r = await chatReply(body.messages, b ? { buyer: b, setup: getSetup(b.id), view: body.view } : {});
    return r.ok ? json({ reply: r.reply }) : json({ error: r.error }, r.status);
  }

  // Old links from earlier emails keep working.
  m = path.match(OLD);
  if (m && isGet) return CODE_RE.test(m[1]) ? respond(null, 308, { Location: `/setup/${m[1]}` }) : html(badCodePage(), 404);

  m = path.match(SETUP);
  if (m && isGet) {
    const r = lookupBuyer(m[1], ip);
    if (r.error) return r.error;
    const b = r.buyer!;
    const sess = session(req, inline);
    let s = getSetup(b.id);
    if (url.searchParams.get("preview") === "dashboard" && s.phase !== "done") return html(dashboardPreview(`/setup/${m[1]}`, url.searchParams.get("section"), url.searchParams.get("view")));
    const flash = s.flash;
    if (flash) s = updateSetup(b.id, (x) => { delete x.flash; });
    const want = url.searchParams.get("step") as StepId | null;
    let view: StepId = s.phase === "done" ? "done" : want && STEPS.includes(want) && canView(b, s, want) ? want : s.step;
    if (!canView(b, s, view)) view = firstOpen(b, s);
    const opt = /^[a-z]{2,12}$/.test(url.searchParams.get("opt") || "") ? url.searchParams.get("opt")! : "";
    return html(wizardPage(b, s, m[1], sess.sid, view, flash, opt), 200, sess.set ? { "Set-Cookie": sess.set } : {});
  }

  m = path.match(STATUS);
  if (m && isGet) {
    const r = lookupBuyer(m[1], ip);
    if (r.error) return respond(JSON.stringify({ error: "gone" }), 404, { "Content-Type": "application/json" });
    const s = getSetup(r.buyer!.id);
    const from = Number(url.searchParams.get("from") || 0) || 0;
    const log = logRead(r.buyer!.id, from);
    return respond(JSON.stringify({ rev: statusRev({ b: r.buyer!, s }), phase: s.phase, step: s.step, log: log.text.slice(-60000), next: log.next }), 200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  }

  m = path.match(ACTION);
  if (m) {
    if (method !== "POST") return redirect(`/setup/${m[1]}`);
    const r = lookupBuyer(m[1], ip);
    if (r.error) return r.error;
    const b = r.buyer!;
    const f = await readForm(req);
    if (!f) return respond("Too large", 413);
    const token = f.t || "";
    const sid = inline ? verifyTwinForm(m[1], token) : cookie(req, "ws");
    if (!sameOrigin(req) || !sid || (!inline && !csrfOk(sid, m[1], token))) return html(forbiddenPage(), 403);
    if (inline) inline.formSession = sid;
    // "Locked out? Reset your owner password": the one-time link is shown on this response only, never saved.
    if (m[2] === "owner-reset") {
      const s0 = getSetup(b.id);
      const wait = allow(`ownerreset:${b.id}`, 5, 10 * 60_000);
      const r = s0.phase !== "done" ? null : wait ? null : await ownerResetLink(b.id, appUrlOf(s0));
      const flash = !r
        ? { kind: "err" as const, text: wait ? `That was a lot of tries. Wait ${Math.ceil(wait / 60)} minutes and try again.` : "Your agency isn't finished yet." }
        : r.ok
          ? { kind: "ok" as const, text: `Here is your reset link. It works once and runs out in ${r.minutes} minutes. Your agency records this in its audit log.`, link: r.url }
          : { kind: "err" as const, text: r.message };
      console.log(`[owner-reset] buyer ${b.id}: ${r ? (r.ok ? "link issued" : r.reason) : "not allowed"}`);
      return html(wizardPage(b, getSetup(b.id), m[1], sid, "done", flash));
    }
    const act = actions[m[2]];
    if (!act) return html(notFoundPage(), 404);
    updateSetup(b.id, (s) => { delete s.moved; }); // nextStep() sets it again when this form moves the buyer on
    let flash = null;
    try {
      flash = await act(b, m[2] === "brand" ? { ownerEmail: f.ownerEmail || "", ownerName: f.ownerName || "" } : f);
    } catch (e) {
      console.error(`[action] ${m[2]} for buyer ${b.id}: ${(e as Error)?.name || "error"}`);
      flash = { kind: "err" as const, text: "Something went wrong on our side. Please try again." };
    }
    const view = STEPS.includes(f.v as StepId) ? f.v : "";
    const at = getSetup(b.id);
    const moved = at.moved;
    updateSetup(b.id, (s) => {
      delete s.moved;
      if (flash) { if (flash.form) for (const k of Object.keys(flash.form)) if (/token|key|pass|secret|^t$/i.test(k)) delete flash.form[k]; s.flash = flash; }
      // Kept so "I need a person" can tell us what went wrong on this step.
      if (flash?.kind === "err" && view) noteStepError(s, view as StepId, redact(flash.text, secretValues(b.id)));
    });
    // A form that moved the buyer on goes to the step it moved them to, whichever step they were looking at (Back, the sidebar, a returned sign-in).
    // One that didn't (an error, or "stay here and show the result") goes back to the step it came from, and the voice choice they had open.
    const opt = /^[a-z]{2,12}$/.test(f.opt || "") ? `&opt=${f.opt}` : "";
    if (m[2] === "start") return redirect(`/setup/${m[1]}`); // Start goes to wherever the buyer's saved step is
    return redirect(moved ? landing(m[1], view, at.step, moved) : view ? `/setup/${m[1]}?step=${view}${opt}` : `/setup/${m[1]}`);
  }

  if (path.startsWith("/setup/") || path === "/setup") {
    const retry = allow(`bad:${ip}`, CONFIG.lookupsPerMinute, 60_000);
    return retry ? tooMany(retry) : html(badCodePage(), 404);
  }
  return html(notFoundPage(), 404);
}

const opts = {
  port: CONFIG.port,
  maxRequestBodySize: 3 * 1024 * 1024, // 128 KB is plenty for every route except /api/tickets (a screenshot of up to 2 MB); each route checks its own size
  development: false,
  idleTimeout: 60,
  async fetch(req: Request, srv: Bun.Server<unknown>) {
    const inline = twinInlineRequest(req, { mock: ANY_MOCK, fixtureParent: process.env.TWIN_INLINE_FIXTURE_PARENT });
    if (!inline) return handle(req, srv);
    return twinInlineResponse(await handle(req, srv, inline), inline);
  },
  error(e: Error) {
    console.error(`[server] ${e?.name || "error"}`); // never the message: it could quote a request
    return new Response("Something went wrong.", { status: 500, headers: { ...SECURITY_HEADERS, "Content-Type": "text/plain" } });
  },
};
const server = Bun.serve({ ...opts, hostname: CONFIG.host });
startTicker();
startAlerts();

console.log(`AI agency setup site on http://${server.hostname}:${server.port}  data: ${CONFIG.dataDir}`);
if (ANY_MOCK) console.log(`TEST MODE: ${Object.entries({ PREVIEW_JUMP: CONFIG.previewJump, MOCK_RAILWAY: CONFIG.mockRailway, MOCK_CF: CONFIG.mockCF, MOCK_RESEND: CONFIG.mockResend, MOCK_TELNYX: CONFIG.mockTelnyx, MOCK_OAUTH: CONFIG.mockOAuth }).filter(([, v]) => v).map(([k]) => k).join(" ")} (fake providers; nothing real is called)`);
