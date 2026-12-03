// Native buyer portal. All visible data comes from the authenticated Sage buyer row.
import { CODE_RE, CONFIG, db, PLAIN_AGENCY_NAME, type Buyer } from "./lib";
import { readBody } from "./form-body";
import { esc } from "./pages";
import { outreachEmbed, trainingMedia, trainingView } from "./training";
import { renderSalesOffer, handleSalesOffer } from "./sales-offers";
import { buyerLaunchReviewHtml, editBuyerContactEmail } from "./launch-review";
import { saveWebsiteSettings, websiteSettingsForm } from "./website-settings";
import { staticWebsitePresets, websiteDownload, websiteFields, websitePreview } from "./website";
import { salesDownloads, salesKitPage } from "./buyer-sales-kit";
import { getLaunchPlan, parseLaunchPlan, websiteStates } from "./launch-planning";
import { sendSiteMail } from "./mailer";
import { appUrlOf } from "./setup";
import { csrfOk, csrfToken, getSetup, isOptional, OPTIONAL_HUB, STEPS, type SetupData, type StepId } from "./store";
import { appBase, bearerOf, buyerBySyncToken, callToken } from "./sync";
import { probeCapability } from "./buyer-portal-probe";
import { buyerSupportPage, submitBuyerSupport, supportPath, type SupportResult } from "./buyer-portal-support";
import { ticketHooks, ticketTables } from "./tickets";
import { sageBuyerPortalEnabled } from "./buyer-portal-eligibility";
import {
  buyerPortalInvitePath, capabilityMac, issueCode, issueHandoff, nonce, noncePattern, normalizeEmail,
  portalBuyer, preparePortal, purgeExpired, redeemHandoff, rememberIntent, same, sessionSeconds, signOut,
  verifyCode, withinLimit,
} from "./buyer-portal-store";

const site = new URL(CONFIG.siteUrl);
const secure = site.protocol === "https:";
const prefix = secure ? "__Host-bp_" : "bp_";
const security = {
  "Cache-Control": "no-store", "Referrer-Policy": "same-origin", "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; style-src 'self'; media-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "X-Frame-Options": "DENY", "X-Robots-Tag": "noindex, nofollow",
};
// Allow only the pinned walkthrough's provider and only on authenticated
// training/marketing pages; no frame access for sign-in, ordinary library entries,
// downloads or other buyer routes.
const outreachHeaders = () => ({
  "Content-Security-Policy": security["Content-Security-Policy"] + `; frame-src ${outreachEmbed}`,
});
const cookie = (name: string, value: string, seconds: number) =>
  `${prefix}${name}=${value}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}; Max-Age=${seconds}`;
function readCookie(req: Request, name: string): string {
  const key = prefix + name + "=";
  const values = (req.headers.get("cookie") || "").split(/;\s*/).filter(x => x.startsWith(key));
  const value = values.length === 1 ? values[0].slice(key.length) : "";
  return noncePattern.test(value) ? value : "";
}

const html = (title: string, content: string, status = 200, extra: Record<string, string> = {}) => new Response(
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Buyer portal</title><link rel="stylesheet" href="/styles.css"></head>
<body><main class="wrap"><header class="hero small"><h1>${esc(title)}</h1></header>${content}</main></body></html>`,
  { status, headers: { ...security, "Content-Type": "text/html; charset=utf-8", ...extra } },
);
const redirect = (to: string, extra: Record<string, string> = {}) => new Response(null, {
  status: 303, headers: { ...security, Location: to, ...extra },
});
const error = (message: string, status = 403) => html(message, '<a href="/buyer">Return to your buyer portal</a>', status);
const hidden = (sid: string) => `<input type="hidden" name="t" value="${csrfToken(sid, "buyer-portal")}">`;
function signIn(browser: string, invite: string, fresh: boolean) {
  return html("Sign in to your buyer portal", `<section class="card"><form method="post" action="/buyer/code">
    ${hidden(browser)}<input type="hidden" name="invite" value="${esc(invite)}">
    <div class="field"><label for="email">Your buyer email</label><input id="email" type="email" autocomplete="email" name="email" maxlength="200" required></div>
    <button class="btn" type="submit">Email me a code</button></form></section><p><a href="/launch-preview">Explore the sample agency</a></p>`, 200,
    fresh ? { "Set-Cookie": cookie("browser", browser, 1800) } : {});
}

function verifyForm(browser: string, failed = false, invite = "") {
  const selector = /^[1-9]\d{0,14}\.[A-Za-z0-9_-]{43}$/.test(invite) ? invite : "";
  const retry = selector ? "/buyer/invite/" + selector : "/buyer";
  return html("Enter your sign-in code", `<section class="card"><p>${failed ? "That code is invalid or expired." : "If this email has access, a code is on its way. It expires in 10 minutes."}</p>
    <form method="post" action="/buyer/verify">${hidden(browser)}<input type="hidden" name="invite" value="${esc(selector)}">
    <div class="field"><label for="code">Eight-digit code</label><input id="code" name="code" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" required></div>
    <button class="btn" type="submit">Sign in</button></form></section><a href="${esc(retry)}">Request another code</a>`, failed ? 403 : 200);
}

// getSetup also opens a wizard row on first use. A portal visit only projects installer state.
function savedSetup(buyerId: number): SetupData {
  return db().query("SELECT 1 FROM setups WHERE buyer_id = ?").get(buyerId)
    ? getSetup(buyerId) : { step: "welcome", phase: "idle" };
}
function agencyOrigin(setup: SetupData) {
  const base = appBase(appUrlOf(setup));
  if (!base) return null;
  const u = new URL(base);
  if (u.protocol !== "https:" || u.port || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(u.hostname)
    || /(^|\.)(localhost|local|internal|localdomain)$/.test(u.hostname) || u.origin === site.origin) return null;
  return u.origin;
}

const steps: Record<StepId, string> = {
  welcome: "Welcome", brand: "Agency branding", railway: "Hosting", phones: "Phone service", ai: "AI provider",
  extras: "Optional connections", install: "Install your agency", done: "Setup complete", email: "Email",
  domain: "Domain", calendars: "Calendars", vapi: "Voice service", twilio: "Phone numbers",
};

function progress(s: SetupData) {
  if (s.phase === "done") return "Setup complete";
  if (s.phase === "failed" || s.phase === "create_failed") return "Installation needs attention";
  if (s.phase !== "idle") return "Installation in progress";
  const main = STEPS.filter(step => !isOptional(step));
  const index = main.indexOf(isOptional(s.step) ? OPTIONAL_HUB : s.step);
  return `Step ${Math.max(1, index + 1)} of ${main.length} · ${steps[s.step] || "Welcome"}`;
}

function businessName(b: Buyer, s: SetupData, assignedBrand?: string) {
  const brand = s.brand?.deferred || s.brand?.productName === PLAIN_AGENCY_NAME ? "" : s.brand?.productName;
  return brand || assignedBrand || s.prefill?.agencyName || b.name;
}

function home(b: Buyer, sid: string) {
  const s = savedSetup(b.id), plan = getLaunchPlan(b.id);
  const name = businessName(b, s, plan.brand);
  const website = parseLaunchPlan({ launchWebsite: plan.website, launchWebsiteState: plan.websiteState });
  const address = website.ok && website.plan.website ? website.plan.website : "";
  const websiteState = website.ok ? websiteStates[website.plan.websiteState] : websiteStates.pending;
  const origin = agencyOrigin(s);
  const wizard = CODE_RE.test(b.code) ? `/setup/${b.code}` : "";
  const setup = wizard ? `<a class="btn${origin ? " ghost" : ""}" href="${esc(wizard)}">Continue setup</a>` : "";
  return html(name, `<section class="card"><dl>
    <dt>Website</dt><dd>${esc(websiteState)}${address ? ` · <a href="${esc(address)}" rel="noreferrer">${esc(address)}</a>` : ""}</dd>
    <dt>Domain</dt><dd>${esc(plan.domain || s.domain?.zone || s.domain?.host || "Pending")}</dd>
    <dt>Setup progress</dt><dd>${esc(progress(s))}</dd></dl>
    <div class="row">${origin ? `<form method="post" action="/buyer/dashboard">${hidden(sid)}<button type="submit" class="btn">Open agency dashboard</button></form>` : ""}${setup}</div></section>
    <section class="card"><h2>Resources</h2><ul><li><a href="/buyer/sales-kit">Find customers · Sales toolkit</a></li><li><a href="/buyer/training">Training library</a></li><li><a href="/buyer/packages">Sales packages</a></li><li><a href="/buyer/website">Website designs</a></li></ul></section>
    ${buyerLaunchReviewHtml(b.id, hidden(sid))}
    <section class="card"><h2>Support</h2><p>Ask your launch support team for help and view their replies.</p><a class="btn ghost" href="/buyer/support">Your support requests</a></section>
    <form method="post" action="/buyer/logout">${hidden(sid)}<button class="btn ghost" type="submit">Sign out</button></form>`, 200,
    origin ? { "Content-Security-Policy": security["Content-Security-Policy"].replace("form-action 'self'", `form-action 'self' ${origin}`) } : {});
}


interface PortalDeps {
  sendCode: (to: string, code: string) => Promise<void>;
  probe: (origin: string, nonce: string) => Promise<string | null>;
}
const sendCode: PortalDeps["sendCode"] = async (to, code) => {
  await new Promise<void>(resolve => setImmediate(resolve));
  await sendSiteMail(to, "Your buyer portal sign-in code", `Your sign-in code is ${code}. Enter it in the browser where you requested it. It expires in 10 minutes.\n\nIf you didn't request a code, ignore this email.`);
};
const windowMs = 15 * 60_000;
async function openDashboard(sid: string, b: Buyer, probe: PortalDeps["probe"]) {
  // Discard an unused intent from a previous successful probe before attempting a new one.
  rememberIntent(sid, null);
  const origin = agencyOrigin(savedSetup(b.id));
  if (!origin) return error("Your agency dashboard address is unavailable.", 409);
  const key = callToken(b.id);
  if (!key) return redirect(origin + "/login");
  const challenge = nonce();
  let proof: string | null;
  try { proof = await probe(origin, challenge); }
  catch {
    return html("Could not verify your dashboard", `<p><a href="${esc(origin)}/login" rel="noreferrer">Use the normal dashboard sign-in</a></p><a href="/buyer">Return to your portal</a>`, 503);
  }
  if (portalBuyer(sid)?.id !== b.id || agencyOrigin(savedSetup(b.id)) !== origin || callToken(b.id) !== key)
    return error("Your agency access changed. Open your portal again.");
  if (proof === null) return redirect(origin + "/login");
  if (!same(capabilityMac(key, challenge, origin), proof)) return error("This dashboard could not verify the agency connection.");
  rememberIntent(sid, origin);
  return redirect(origin + "/api/buyer-portal/start");
}

async function redeem(req: Request) {
  if (req.headers.has("origin")) return error("Invalid authorization.");
  const raw = await readBody(req, "application/json");
  let ticket: unknown;
  try { ticket = JSON.parse(raw ?? "")?.ticket; } catch { return error("Invalid authorization."); }
  if (typeof ticket !== "string" || !/^[A-Za-z0-9_-]{1,2048}\.[A-Za-z0-9_-]{43}$/.test(ticket))
    return error("Invalid authorization.");
  const rawToken = bearerOf(req);
  if (!buyerBySyncToken(rawToken)) return error("Invalid authorization.");
  // The installer and an inventory importer can use different SQLite connections.
  // Read the current install, buyer and grants in the same transaction that spends the ticket.
  const consumed = db().transaction((grant: string) => {
    const buyerId = buyerBySyncToken(rawToken);
    if (!buyerId) return false;
    const aud = agencyOrigin(savedSetup(buyerId));
    return !!aud && redeemHandoff(buyerId, grant, aud);
  }).immediate(ticket);
  if (!consumed) return error("Invalid authorization.");
  return new Response('{"ok":true}', { headers: { ...security, "Content-Type": "application/json" } });
}

export async function buyerPortalRoute(req: Request, ip: string, deps: Partial<PortalDeps> = {}): Promise<Response | null> {
  if (!sageBuyerPortalEnabled()) return null;
  const url = new URL(req.url), path = url.pathname;
  if (path !== "/buyer" && !path.startsWith("/buyer/")) return null;
  if ((req.headers.get("host") || url.host).toLowerCase() !== site.host || (!secure && !["localhost", "127.0.0.1", "[::1]"].includes(site.hostname)))
    return error("Page unavailable.", 404);
  preparePortal();
  purgeExpired();
  if (path === "/buyer/redeem" && req.method === "POST") return redeem(req);

  const browser = readCookie(req, "browser"), sid = readCookie(req, "session");
  const invitation = path.match(/^\/buyer\/invite\/([1-9]\d{0,14}\.[A-Za-z0-9_-]{43})$/);
  const support = supportPath(path);
  if (req.method === "GET" && (path === "/buyer" || invitation)) {
    // The importer can modify or replace a buyer using another connection. Read
    // eligibility and all of that buyer's displayed setup data in one snapshot.
    return db().transaction(() => {
      const b = portalBuyer(sid);
      if (b && (!invitation || buyerPortalInvitePath(b) === path)) return home(b, sid);
      if (b) return error("Sign out of the open portal before using another invitation.", 409);
      return signIn(browser || nonce(), invitation?.[1] || "", !browser);
    }).deferred();
  }
  if (req.method === "GET" && ["/buyer/website", "/buyer/website/preview", "/buyer/website/download"].includes(path)) {
    return db().transaction(() => {
      const buyer = portalBuyer(sid);
      if (!buyer) return error("Sign in to your buyer portal.");
      const fields = websiteFields(buyer.id);
      if (path === "/buyer/website") {
        const designs = fields ? staticWebsitePresets.map(p => `<li>${esc(p.name)} · <a href="/buyer/website/preview?preset=${p.id}">Preview</a> · <a href="/buyer/website/download?preset=${p.id}">Download ZIP</a></li>`).join("") : "";
        const settings = fields ? websiteSettingsForm(buyer.id, csrfToken(sid, "buyer-portal")) : "";
        return html("Website designs", `<section class="card">${fields ? `<h2>${esc(fields.brand)}</h2><ul>${designs}</ul>` : "<p>Your agency website designs will appear once your brand is confirmed.</p>"}</section>${settings ?? ""}<p><a href="/buyer">Back to buyer portal</a></p>`);
      }
      if (!fields) return error("Website design unavailable.", 404);
      const preset = url.searchParams.get("preset") ?? undefined;
      const render = path.endsWith("/preview") ? websitePreview : websiteDownload;
      return render(buyer.id, preset) ?? error("Website design unavailable.", 404);
    }).deferred();
  }
  const training = /^\/buyer\/training(?:\/([a-f0-9-]{36})(\/media)?)?$/.exec(path);
  if (training && (req.method === "GET" || (training[2] && req.method === "HEAD"))) {
    if (!portalBuyer(sid)) return error("Sign in to your buyer portal.");
    if (training[2]) return trainingMedia(training[1], req) ?? error("Video unavailable.", 404);
    const content = trainingView("/buyer/training", training[1]);
    return content === null ? error("Video unavailable.", 404) : html("Training library", content + '<p><a href="/buyer">Back to buyer portal</a></p>', 200, training[1] ? {} : outreachHeaders());
  }
  if (path === "/buyer/packages" && req.method === "GET") {
    const buyer = portalBuyer(sid);
    if (!buyer) return error("Sign in to your buyer portal.");
    return html("Sales packages", renderSalesOffer(db(), buyer.id, { action: path, csrfField: "t", csrfToken: csrfToken(sid, "buyer-portal") }) + '<p><a href="/buyer">Back to buyer portal</a></p>');
  }
  const kit = /^\/buyer\/sales-kit(?:\/([a-z-]+\.(?:csv|txt)))?$/.exec(path);
  if (req.method === "GET" && kit) {
    const buyer = portalBuyer(sid);
    if (!buyer) return error("Sign in to your buyer portal.");
    const brand = businessName(buyer, savedSetup(buyer.id), getLaunchPlan(buyer.id).brand);
    if (!kit[1]) return html("Sales toolkit", salesKitPage(brand), 200, outreachHeaders());
    const file = salesDownloads(brand)[kit[1]];
    if (!file) return error("Resource unavailable.", 404);
    return new Response(file.body, { headers: { ...security,
      "Content-Type": kit[1].endsWith(".csv") ? "text/csv; charset=utf-8" : "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="${kit[1]}"`,
    } });
  }
  if (path === "/buyer/authorize" && req.method === "GET") {
    const b = portalBuyer(sid);
    const aud = b && agencyOrigin(savedSetup(b.id));
    if (!b || !aud || url.searchParams.get("aud") !== aud) return error("Start from your buyer portal.");
    const ticket = issueHandoff(sid, b, aud, url.searchParams.get("challenge") || "");
    return ticket ? redirect(aud + "/api/buyer-portal/return#" + ticket) : error("Start from your buyer portal.");
  }
  if (support && !support.reply && req.method === "GET") {
    if (!portalBuyer(sid)) return error("Sign in to your buyer portal.");
    ticketTables();
    return db().transaction(() => {
      const b = portalBuyer(sid);
      if (!b) return error("Sign in to your buyer portal.");
      const p = buyerSupportPage(b, hidden(sid), support.id, "", 200, url.searchParams.get("topic") === "name" ? "Help choosing my business name" : "");
      return html(p.title, p.content, p.status);
    }).deferred();
  }
  const supportPost = !!support && (support.id === undefined || support.reply);
  if (req.method !== "POST" || !(supportPost || ["/buyer/code", "/buyer/verify", "/buyer/dashboard", "/buyer/logout", "/buyer/packages", "/buyer/contact-email", "/buyer/website/settings"].includes(path))) return error("Page unavailable.", 404);
  if (req.headers.get("origin") !== site.origin) return error("Open the form on your buyer portal.");
  const raw = await readBody(req, "application/x-www-form-urlencoded", path === "/buyer/packages" ? 256 * 1024 : supportPost ? 16384 : 4096);
  if (raw === null) return error("Invalid form.", 400);
  const form = new URLSearchParams(raw);
  const anonymous = path === "/buyer/code" || path === "/buyer/verify";
  const csrfSid = anonymous ? browser : sid;
  if (!csrfSid || !csrfOk(csrfSid, "buyer-portal", form.get("t") || "")) return error("Open the form on your buyer portal.");
  const b = portalBuyer(sid);
  if (anonymous && b) return redirect("/buyer");

  if (path === "/buyer/code") {
    // A resend limit follows the requester. A mailbox-wide bucket lets anyone exhaust
    // another buyer's allowance. Keep the current code usable when suppressing resends.
    if (!withinLimit("send-browser", browser, 3, windowMs)) return verifyForm(browser, false, form.get("invite") || "");
    if (!withinLimit("send-ip", ip, 20, windowMs)) return error("Too many requests. Try again in 15 minutes.", 429);
    const email = normalizeEmail(form.get("email") || "").slice(0, 201);
    // Do the same local challenge work for unknown addresses. The HTTP response never waits for SMTP.
    const code = issueCode(browser, email, form.get("invite") || "");
    if (code) void (deps.sendCode || sendCode)(email, code).catch(() => {});
    return verifyForm(browser, false, form.get("invite") || "");
  }
  if (path === "/buyer/verify") {
    if (!withinLimit("verify-ip", ip, 50, windowMs)) return error("Too many requests. Try again in 15 minutes.", 429);
    const session = verifyCode(browser, form.get("code") || "");
    return session ? redirect("/buyer", { "Set-Cookie": cookie("session", session, sessionSeconds) }) : verifyForm(browser, true, form.get("invite") || "");
  }
  if (!b) return error("Sign in to your buyer portal.");
  if (path === "/buyer/packages" || path === "/buyer/contact-email" || path === "/buyer/website/settings") {
    const result = db().transaction(() => {
      if (portalBuyer(sid)?.id !== b.id) return { ok: false, status: 403, message: "Sign in to your buyer portal." } as const;
      if (path === "/buyer/website/settings") return saveWebsiteSettings(b.id, form);
      return path === "/buyer/packages" ? handleSalesOffer(db(), b.id, form) : editBuyerContactEmail(b.id, form);
    }).immediate();
    if (!result.ok) return error(result.message, result.status);
    if (path === "/buyer/website/settings") return redirect("/buyer/website");
    return redirect(path === "/buyer/packages" ? path : "/buyer");
  }
  if (supportPost) {
    ticketTables();
    const result = db().transaction((): SupportResult => {
      const current = portalBuyer(sid);
      if (!current || current.id !== b.id) return { ok: false, status: 403, message: "Sign in to your buyer portal." };
      if (!withinLimit("support", String(b.id), 40, 60 * 60_000)) return { ok: false, status: 429, message: "Too many support requests. Try again in an hour." };
      return submitBuyerSupport(current, form, support!.id);
    }).immediate();
    if (!result.ok) return error(result.message, result.status);
    if (result.created) void ticketHooks.notifyNewTicket(result.created).catch(() => {});
    return redirect("/buyer/support/" + result.id);
  }
  if (path === "/buyer/logout") { signOut(sid); return redirect("/buyer", { "Set-Cookie": cookie("session", "", 0) }); }
  if (!withinLimit("dashboard", String(b.id), 20, windowMs)) return error("Too many requests. Try again in 15 minutes.", 429);
  return openDashboard(sid, b, deps.probe || probeCapability);
}
