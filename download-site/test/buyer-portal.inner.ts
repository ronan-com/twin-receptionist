import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHmac } from "node:crypto";

const site = "https://setup.example.test";
const agency = "https://agency.example.test";
const directory = mkdtempSync(join(tmpdir(), "buyer-portal-"));
process.env.DATA_DIR = directory;
process.env.SITE_URL = site;
process.env.SETUP_SECRET_KEY = Buffer.alloc(32, 8).toString("base64");
process.env.UNIFIED_BUYER_PORTAL = "1";
process.env.TRAINING_OUTREACH_URL = "";
const { addBuyer, db, findBuyer, revokeBuyer, restoreBuyer } = await import("../lib");
const { updateSetup } = await import("../store");
const { buyerBySyncToken, newSyncToken } = await import("../sync");
const { saveLaunchPlan } = await import("../launch-planning");
const { buyerPortalRoute } = await import("../buyer-portal");
const { buyerPortalInvitePath, buyerForEmail } = await import("../buyer-portal-store");
const { recordReviewedTwinAccess, portalBuyerEligible } = await import("../buyer-portal-eligibility");
afterAll(() => { db().close(); rmSync(directory, { recursive: true, force: true }); });

const { browser, csrf, delivered, deps, requestCode } = await import("./buyer-portal-browser");
function fixture(key: string) {
  const b = addBuyer("Agency " + key, key + "@example.test");
  updateSetup(b.id, s => { s.prefill = { agencyName: b.name, ownerEmail: b.email, ownerName: "Fixture Buyer" }; });
  return b;
}
async function signIn(b: ReturnType<typeof fixture>) {
  const client = browser();
  const { html } = await requestCode(client, b.email);
  const code = delivered.filter(m => m.email === b.email).at(-1)?.code;
  if (!code) throw new Error("Missing fixture message");
  const done = await client.visit("/buyer/verify", { t: csrf(html), code });
  expect(done.res.status).toBe(303);
  return client;
}

test("flag off leaves new paths unhandled and does not initialise portal auth", async () => {
  delete process.env.UNIFIED_BUYER_PORTAL;
  try {
    for (const path of ["/buyer", "/buyer/code", "/buyer/verify", "/buyer/authorize", "/buyer/redeem"]) {
      expect(await buyerPortalRoute(new Request(site + path), "fixture", deps)).toBeNull();
    }
    expect(db().query("SELECT name FROM sqlite_master WHERE name LIKE 'buyer_portal_%'").all()).toHaveLength(0);
  } finally { process.env.UNIFIED_BUYER_PORTAL = "1"; }
});

test("verified mailbox sees only its agency, assigned launch plan and original wizard", async () => {
  const b = fixture("north"), other = fixture("south");
  saveLaunchPlan(b.id, { domain: "north.example.test", website: "https://www.north.example.test/", websiteState: "building" }, "fixture");
  const before = db().query("SELECT * FROM buyers WHERE id=?").get(b.id);
  const client = await signIn(b);
  const { html, res } = await client.visit("/buyer?buyerId=" + other.id);
  expect(html).toContain(b.name);
  expect(html).toContain("north.example.test");
  expect(html).toContain("www.north.example.test");
  expect(html).toContain("Continue setup");
  expect(html).toContain('href="/setup/' + b.code + '"');
  expect(html).not.toContain(other.name);
  expect(html).not.toContain(other.code);
  expect(html).toContain("Setup progress");
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect(db().query("SELECT * FROM buyers WHERE id=?").get(b.id)).toEqual(before);
  expect(findBuyer(b.code)?.id).toBe(b.id);
});

test("buyer home shows the assigned launch brand until the agency sets its product name", async () => {
  const b = fixture("launch-brand");
  const client = await signIn(b);
  expect((await client.visit("/buyer")).html).toContain(`<h1>${b.name}</h1>`);
  saveLaunchPlan(b.id, { brand: "Harbor & Co", domain: "", website: "", websiteState: "pending" }, "fixture");
  expect((await client.visit("/buyer")).html).toContain("<h1>Harbor &amp; Co</h1>");
  updateSetup(b.id, s => { s.brand = { productName: "Harbor Reception", ownerEmail: b.email, ownPhoneAccount: true }; });
  expect((await client.visit("/buyer")).html).toContain("<h1>Harbor Reception</h1>");
});

test("known, missing, ambiguous, demo and revoked addresses get the same challenge screen", async () => {
  const b = fixture("mail");
  const twin = fixture("ambiguous");
  addBuyer("Second agency", twin.email.toUpperCase());
  const demo = addBuyer("Demo agency", "demo@example.test", true);
  const revoked = fixture("revoked");
  revokeBuyer(revoked.id);
  const before = delivered.length;
  const screens = [];
  for (const email of [b.email, "absent@example.test", twin.email, demo.email, revoked.email]) {
    const screen = await requestCode(browser(), email);
    screens.push([screen.res.status, screen.html.replace(csrf(screen.html), "FORM_TOKEN")]);
  }
  for (const screen of screens.slice(1)) expect(screen).toEqual(screens[0]);
  expect(delivered.slice(before).map(m => m.email)).toEqual([b.email]);
  const selector = buyerPortalInvitePath(twin).split("/").pop()!;
  expect(buyerForEmail(twin.email, selector)?.id).toBe(twin.id);
  expect(buyerForEmail(b.email, selector)).toBeNull();
  expect(buyerForEmail(twin.email, selector + "x")).toBeNull();
});

test("a personalized invitation selects the correct duplicate and cannot switch an open portal session", async () => {
  const b = fixture("invited");
  const second = addBuyer("Separate workspace", b.email);
  const client = browser();
  const invite = buyerPortalInvitePath(second);
  const entry = await client.visit(invite);
  expect(entry.html).not.toContain(second.name);
  expect(entry.html).not.toContain(second.code);
  const selector = /name="invite" value="([^"]+)"/.exec(entry.html)?.[1];
  if (!selector) throw new Error("Invitation selector was lost");
  const codeForm = await client.visit("/buyer/code", { email: b.email, t: csrf(entry.html), invite: selector });
  const code = delivered.at(-1)!.code;
  expect(codeForm.html).toContain(`href="${invite}"`);
  expect(codeForm.html).toContain(`name="invite" value="${selector}"`);
  const wrong = code === "00000000" ? "00000001" : "00000000";
  const failed = await client.visit("/buyer/verify", { t: csrf(codeForm.html), code: wrong, invite: selector });
  expect(failed.res.status).toBe(403);
  expect(failed.html).toContain(`href="${invite}"`);
  expect(failed.html).toContain(`name="invite" value="${selector}"`);
  expect(failed.html).not.toContain(`value="${code}"`);
  const resend = await client.visit(invite);
  expect(resend.html).toContain(`name="invite" value="${selector}"`);
  const resent = await client.visit("/buyer/code", { email: b.email, t: csrf(resend.html), invite: selector });
  expect(resent.html).toContain(`href="${invite}"`);
  expect((await client.visit("/buyer/verify", { t: csrf(resent.html), code: delivered.at(-1)!.code, invite: selector })).location).toBe("/buyer");
  const page = await client.visit("/buyer");
  expect(page.html).toContain(second.name);
  expect(page.html).toContain(second.code);
  expect(page.html).not.toContain(b.code);
  expect((await client.visit(buyerPortalInvitePath(b))).res.status).toBe(409);
  expect(db().query("SELECT buyer_id FROM setups WHERE buyer_id=?").get(second.id)).toBeNull();
  db().query("UPDATE buyer_portal_sessions SET expires=0 WHERE buyer_id=?").run(second.id);
  expect((await client.visit("/buyer")).html).not.toContain(second.code);
});

test("browser-bound code, exact Origin and CSRF token, single use and expiry", async () => {
  const b = fixture("challenge"), alice = browser(), bob = browser();
  const { html } = await alice.visit("/buyer");
  const t = csrf(html), start = delivered.length;
  for (const [token, origin] of [[t, "https://elsewhere.example.test"], ["bad", site]]) {
    expect((await alice.visit("/buyer/code", { email: b.email, t: token }, origin)).res.status).toBe(403);
  }
  expect(delivered.length).toBe(start);
  const form = await alice.visit("/buyer/code", { t, email: b.email });
  const code = delivered.at(-1)!.code;
  const stranger = csrf((await bob.visit("/buyer")).html);
  expect((await bob.visit("/buyer/verify", { t: stranger, code })).res.status).not.toBe(303);
  const check = { t: csrf(form.html), code };
  const oldCookies = new Map(alice.cookies);
  expect((await alice.visit("/buyer/verify", check)).res.status).toBe(303);
  alice.cookies.clear();
  for (const [name, value] of oldCookies) alice.cookies.set(name, value);
  expect((await alice.visit("/buyer/verify", check)).res.status).not.toBe(303);
  const another = await requestCode(bob, b.email);
  db().query("UPDATE buyer_portal_codes SET expires = 0 WHERE buyer_id = ?").run(b.id);
  expect((await bob.visit("/buyer/verify", { t: csrf(another.html), code: delivered.at(-1)!.code })).res.status).not.toBe(303);
});

test("one browser exhausting its send budget cannot block a buyer at the same mailbox", async () => {
  const b = fixture("limit"), requester = browser("same-network"), before = delivered.length;
  db().query("UPDATE buyers SET email=? WHERE id=?").run(b.email.toUpperCase(), b.id);
  const first = await requestCode(requester, b.email);
  // More attempts than the IP ceiling still cost this one browser at most three sends.
  for (let n = 0; n < 22; n++) {
    const repeat = await requestCode(requester, b.email);
    expect(repeat.res.status).toBe(first.res.status);
    expect(repeat.html).toBe(first.html);
  }
  expect(delivered.length - before).toBe(3);
  const previous = delivered.at(-1)!.code;
  const owner = browser("same-network");
  const form = await requestCode(owner, b.email.toUpperCase());
  expect(delivered.length - before).toBe(4);
  expect(delivered.at(-1)!.email).toBe(b.email);
  expect((await owner.visit("/buyer/verify", { t: csrf(form.html), code: delivered.at(-1)!.code })).location).toBe("/buyer");
  // Suppressed resends leave the original browser's most recently delivered challenge usable.
  expect((await requester.visit("/buyer/verify", { t: csrf(first.html), code: previous })).location).toBe("/buyer");
});

test("source IP limits survive cookie rotation and code guessing exhausts only that challenge", async () => {
  const capped = fixture("ip-limit"), before = delivered.length;
  for (let i = 0; i < 20; i++) await requestCode(browser("shared-ip"), "unknown-" + i + "@example.test");
  const limited = await requestCode(browser("shared-ip"), capped.email);
  const unknown = await requestCode(browser("shared-ip"), "missing@example.test");
  expect(limited.res.status).toBe(429);
  expect(unknown.res.status).toBe(limited.res.status);
  expect(unknown.html).toBe(limited.html);
  expect(delivered.length).toBe(before);
  await requestCode(browser(), capped.email);
  expect(delivered.length).toBe(before + 1);

  const attempts = fixture("attempts"), client = browser();
  const { html } = await requestCode(client, attempts.email);
  const t = csrf(html), correct = delivered.at(-1)!.code, wrong = correct === "00000000" ? "11111111" : "00000000";
  for (let i = 0; i < 5; i++) await client.visit("/buyer/verify", { t, code: wrong });
  expect((await client.visit("/buyer/verify", { t, code: correct })).res.status).not.toBe(303);
});

test("AppDeploy provisioning predates identity acceptance; withdrawal invalidates a reviewed session", async () => {
  const b = fixture("mapped"), twinId = "1ab30001-b333-4111-8111-000000000001";
  db().exec("CREATE TABLE twin_portal_setups (portal_buyer_id TEXT PRIMARY KEY, buyer_id INTEGER UNIQUE REFERENCES buyers(id), created_at TEXT NOT NULL)");
  db().query("INSERT INTO twin_portal_setups VALUES (?, ?, ?)").run(twinId, b.id, new Date().toISOString());
  const accepted = { buyerId: b.id, twinId, email: b.email, subject: "fixture-account", state: "accepted" } as const;
  expect(portalBuyerEligible(b.id)).toBe(false);
  await requestCode(browser(), b.email);
  expect(delivered.some(m => m.email === b.email)).toBe(false);
  expect(() => recordReviewedTwinAccess({ ...accepted, twinId: crypto.randomUUID() })).toThrow();
  expect(() => recordReviewedTwinAccess({ ...accepted, email: "other@example.test" })).toThrow();
  recordReviewedTwinAccess(accepted);
  const client = await signIn(b);
  recordReviewedTwinAccess(accepted);
  expect((await client.visit("/buyer")).html).toContain(b.name);
  // A later legacy import can introduce a different-case spelling on a second row.
  const other = fixture("ambiguous-mapping");
  db().query("INSERT INTO twin_portal_setups VALUES (?, ?, ?)").run(twinId.toUpperCase(), other.id, new Date().toISOString());
  expect(portalBuyerEligible(b.id)).toBe(false);
  expect(portalBuyerEligible(other.id)).toBe(false);
  expect((await client.visit("/buyer")).html).not.toContain(b.name);
  db().query("DELETE FROM twin_portal_setups WHERE buyer_id=?").run(other.id);
  // A distinct Twin workspace using an already-reserved mailbox must be reviewed,
  // even if it has no accepted account or is currently revoked.
  const emailCollision = addBuyer("Conflicting Twin mailbox", b.email.toUpperCase());
  db().query("INSERT INTO twin_portal_setups VALUES (?, ?, ?)").run(crypto.randomUUID(), emailCollision.id, new Date().toISOString());
  revokeBuyer(emailCollision.id);
  expect(portalBuyerEligible(b.id)).toBe(false);
  expect((await client.visit("/buyer")).html).not.toContain(b.name);
  const before = delivered.length;
  await requestCode(browser(), b.email);
  expect(delivered.length).toBe(before);
  expect(() => recordReviewedTwinAccess(accepted)).toThrow("mailbox conflicts");
  db().query("DELETE FROM twin_portal_setups WHERE buyer_id=?").run(emailCollision.id);
  expect(() => recordReviewedTwinAccess({ ...accepted, subject: "different-account" })).toThrow();
  recordReviewedTwinAccess({ ...accepted, state: "withheld" });
  recordReviewedTwinAccess(accepted);
  expect((await client.visit("/buyer")).html).not.toContain(b.name);
  db().query("DELETE FROM twin_portal_setups WHERE buyer_id=?").run(b.id);
  expect(portalBuyerEligible(b.id)).toBe(false);
});

test("renewed portal invitations expire with the original wizard and preserve the buyer on replacement", async () => {
  const { renewInvitation } = await import("../invite-renewal");
  const savedFlag = process.env.UNIFIED_LAUNCH_PLANNING;
  process.env.UNIFIED_LAUNCH_PLANNING = "1";
  try {
    const b = fixture("renewed-portal");
    updateSetup(b.id, s => { s.step = "brand"; });
    const renew = () => renewInvitation(b.id, { confirmRenew: "1" }, "fixture", code => code);
    const buyer = () => db().query("SELECT * FROM buyers WHERE id=?").get(b.id) as typeof b;
    const oldInvite = buyerPortalInvitePath(b), signedIn = await signIn(b);
    const pending = browser();
    const challenge = await requestCode(pending, b.email);
    const oldCode = delivered.at(-1)!.code;
    const beforeSetup = db().query("SELECT data FROM setups WHERE buyer_id=?").get(b.id);
    const renewal = renew();
    if (!renewal.ok) throw new Error(renewal.message);
    const first = buyer(), firstInvite = buyerPortalInvitePath(first);
    expect(first.id).toBe(b.id);
    expect(first.code).not.toBe(b.code);
    expect(firstInvite).not.toBe(oldInvite);
    expect(db().query("SELECT data FROM setups WHERE buyer_id=?").get(b.id)).toEqual(beforeSetup);
    expect((await signedIn.visit("/buyer")).html).not.toContain(b.name);
    expect((await pending.visit("/buyer/verify", { t: csrf(challenge.html), code: oldCode })).res.status).toBe(403);
    const inviteCode = async (path: string) => {
      const client = browser(), entry = await client.visit(path);
      const selector = path.split("/").at(-1)!;
      expect(entry.html).toContain(`name="invite" value="${selector}"`);
      const form = await client.visit("/buyer/code", { t: csrf(entry.html), email: b.email, invite: selector });
      return { client, form };
    };
    const before = delivered.length;
    await inviteCode(oldInvite);
    expect(delivered.length).toBe(before);
    const current = await inviteCode(firstInvite);
    const freshCode = delivered.at(-1)!.code;
    expect(delivered.length).toBe(before + 1);
    expect((await current.client.visit("/buyer/verify", { t: csrf(current.form.html), code: freshCode })).location).toBe("/buyer");
    expect((await current.client.visit("/buyer")).html).toContain(`/setup/${first.code}`);
    const waiting = await inviteCode(firstInvite), waitingCode = delivered.at(-1)!.code;
    db().query("UPDATE agency_invite_expiry SET expires_at=? WHERE buyer_id=?").run(new Date(Date.now() - 1000).toISOString(), b.id);
    expect(portalBuyerEligible(b.id)).toBe(false);
    expect((await current.client.visit("/buyer")).html).not.toContain(first.code);
    expect((await waiting.client.visit("/buyer/verify", { t: csrf(waiting.form.html), code: waitingCode })).res.status).toBe(403);
    const expired = delivered.length;
    await inviteCode(firstInvite);
    await requestCode(browser(), b.email);
    expect(delivered.length).toBe(expired);
    const renewedAgain = renew();
    if (!renewedAgain.ok) throw new Error(renewedAgain.message);
    const replacement = buyer(), replacementInvite = buyerPortalInvitePath(replacement);
    expect(replacement.id).toBe(b.id);
    expect(replacementInvite).not.toBe(firstInvite);
    expect((await current.client.visit("/buyer")).html).not.toContain(replacement.code);
    await inviteCode(firstInvite);
    expect(delivered.length).toBe(expired);
    const newBrowser = await inviteCode(replacementInvite);
    expect(delivered.length).toBe(expired + 1);
    expect((await newBrowser.client.visit("/buyer/verify", { t: csrf(newBrowser.form.html), code: delivered.at(-1)!.code })).location).toBe("/buyer");
    expect((await newBrowser.client.visit("/buyer")).html).toContain(`/setup/${replacement.code}`);
    // A completed installation does not lose its existing owner-login path on expiry.
    db().query("UPDATE agency_invite_expiry SET expires_at=? WHERE buyer_id=?").run(new Date(Date.now() - 1000).toISOString(), b.id);
    updateSetup(b.id, s => { s.phase = "done"; s.step = "done"; });
    expect(portalBuyerEligible(b.id)).toBe(true);
  } finally {
    if (savedFlag === undefined) delete process.env.UNIFIED_LAUNCH_PLANNING;
    else process.env.UNIFIED_LAUNCH_PLANNING = savedFlag;
  }
});

test("owner email changes and revoke/restore never resurrect the old portal session", async () => {
  const b = fixture("transfer"), first = await signIn(b);
  revokeBuyer(b.id);
  restoreBuyer(b.id);
  expect((await first.visit("/buyer")).html).not.toContain(b.name);
  const second = await signIn(b);
  db().query("UPDATE buyers SET email=? WHERE id=?").run("new-owner@example.test", b.id);
  expect((await second.visit("/buyer")).html).not.toContain(b.name);
});

test("handoff requires a dashboard click, the bound agency and live buyer; single winner on concurrent redemption", async () => {
  const b = fixture("handoff"), other = fixture("different");
  const keys = newSyncToken(b.id), otherKeys = newSyncToken(other.id);
  updateSetup(b.id, s => {
    s.phase = "done"; s.step = "done"; s.resultUrl = agency;
    s.firstLogin = { token: "fixture-original-first-login", at: new Date().toISOString() };
  });
  const original = db().query("SELECT data FROM setups WHERE buyer_id=?").get(b.id);
  const client = await signIn(b);
  const home = await client.visit("/buyer");
  expect(home.html).not.toContain("fixture-original-first-login");
  expect(home.res.headers.get("content-security-policy")).toContain("form-action 'self' " + agency);
  const t = csrf(home.html);
  const authorize = "/buyer/authorize?" + new URLSearchParams({ aud: agency, challenge: "a".repeat(43) });
  const probe = async (origin: string, nonce: string) =>
    createHmac("sha256", keys.callToken).update("buyer-portal:v1:capability\n" + nonce + "\n" + origin).digest("base64url");
  const open = () => client.visit("/buyer/dashboard", { t, next: "https://elsewhere.example.test" }, site, { probe });
  const issue = async () => {
    expect((await open()).location).toBe(agency + "/api/buyer-portal/start");
    const res = await client.visit(authorize);
    if (!res.location) throw new Error("Missing agency return");
    const url = new URL(res.location);
    expect(url.origin + url.pathname + url.search).toBe(agency + "/api/buyer-portal/return");
    return url.hash.slice(1);
  };
  const redeem = (ticket: string, token: string) => buyerPortalRoute(new Request(site + "/buyer/redeem", {
    method: "POST", headers: { "content-type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ ticket }),
  }), "backchannel", deps);
  expect((await client.visit(authorize)).res.status).toBe(403);
  expect((await client.visit("/buyer/dashboard", { t }, "https://unrelated.example.test", { probe })).res.status).toBe(403);
  expect((await client.visit("/buyer/dashboard", { t }, site, { probe: async () => "bad" })).location).toBeNull();
  const ticket = await issue();
  expect((await client.visit(authorize)).res.status).toBe(403);
  expect((await redeem(ticket, otherKeys.token))?.status).toBe(403);
  expect((await redeem(ticket, keys.callToken))?.status).toBe(403);
  const raced = await Promise.all([redeem(ticket, keys.token), redeem(ticket, keys.token)]);
  expect(raced.map(r => r?.status).sort()).toEqual([200, 403]);
  await open();
  const wrong = await client.visit("/buyer/authorize?" + new URLSearchParams({ aud: "https://elsewhere.example.test", challenge: "a".repeat(43) }));
  expect(wrong.res.status).toBe(403);
  expect(wrong.location).toBeNull();

  const late = await issue();
  db().query("UPDATE buyer_portal_handoffs SET expires=0").run();
  expect((await redeem(late, keys.token))?.status).toBe(403);
  const revoked = await issue();
  // Narrow a running service to another buyer after issue. Neither the valid
  // browser session nor the app's correct backchannel credential bypasses it.
  process.env.UNIFIED_BUYER_PORTAL = `buyer:${other.id}:${Buffer.from(other.code_hash).toString("hex")}`;
  try {
    expect((await client.visit("/buyer")).html).not.toContain(b.code);
    expect((await client.visit(authorize)).res.status).toBe(403);
    expect((await redeem(revoked, keys.token))?.status).toBe(403);
  } finally { process.env.UNIFIED_BUYER_PORTAL = "1"; }
  revokeBuyer(b.id);
  expect((await redeem(revoked, keys.token))?.status).toBe(403);
  expect(buyerBySyncToken(keys.token)).toBe(b.id);
  expect(findBuyer(b.code)?.id).toBe(b.id);
  expect(db().query("SELECT data FROM setups WHERE buyer_id=?").get(b.id)).toEqual(original);
});

test("old or disabled agency falls back to its existing login, without issuing portal authority", async () => {
  const { lacksPortalCapability } = await import("../buyer-portal-probe");
  expect(lacksPortalCapability(401, "application/json")).toBe(true);
  expect(lacksPortalCapability(404, "application/json")).toBe(true);
  expect(lacksPortalCapability(200, "text/html")).toBe(true);
  expect(lacksPortalCapability(500, "application/json")).toBe(false);
  const b = fixture("legacy");
  newSyncToken(b.id);
  updateSetup(b.id, s => { s.phase = "done"; s.step = "done"; s.resultUrl = agency; });
  const client = await signIn(b);
  const t = csrf((await client.visit("/buyer")).html);
  const opened = await client.visit("/buyer/dashboard", { t, redirect: "https://elsewhere.example.test" }, site, { probe: async () => null });
  expect(opened.location).toBe(agency + "/login");
  expect((await client.visit("/buyer/authorize?" + new URLSearchParams({ aud: agency, challenge: "a".repeat(43) }))).res.status).toBe(403);
  const exit = await client.visit("/buyer/logout", { t });
  expect(exit.location).toBe("/buyer");
  expect((await client.visit("/buyer")).html).not.toContain(b.name);
});

test("a failed capability retry leaves normal sign-in available and clears the previous dashboard intent", async () => {
  const b = fixture("unavailable"), keys = newSyncToken(b.id);
  updateSetup(b.id, s => { s.phase = "done"; s.step = "done"; s.resultUrl = agency; });
  const client = await signIn(b);
  const t = csrf((await client.visit("/buyer")).html);
  const open = (probe: NonNullable<typeof deps.probe>) => client.visit("/buyer/dashboard", { t }, site, { probe });
  const authorize = "/buyer/authorize?" + new URLSearchParams({ aud: agency, challenge: "a".repeat(43) });
  expect((await open(async (origin, nonce) => createHmac("sha256", keys.callToken)
    .update("buyer-portal:v1:capability\n" + nonce + "\n" + origin).digest("base64url"))).location).toBe(agency + "/api/buyer-portal/start");
  const failed = await open(async () => { throw new Error("Fixture connection unavailable"); });
  expect(failed.res.status).toBe(503);
  expect(failed.location).toBeNull();
  expect(failed.html).toContain('href="' + agency + '/login"');
  expect((await client.visit(authorize)).res.status).toBe(403);
  expect((await client.visit("/buyer")).html).toContain(b.code);
});

test("a pilot admits only the selected installation, including invitations and pending codes", async () => {
  const outside = fixture("outside-pilot"), pilot = fixture("pilot");
  const visitor = browser();
  const pending = await requestCode(visitor, outside.email);
  const code = delivered.at(-1)!.code;
  const scope = `buyer:${pilot.id}:${Buffer.from(pilot.code_hash).toString("hex")}`;
  process.env.UNIFIED_BUYER_PORTAL = scope;
  try {
    expect((await visitor.visit("/buyer/verify", { t: csrf(pending.html), code })).res.status).toBe(403);
    const nonPilotInvite = buyerPortalInvitePath(outside);
    const entry = await visitor.visit(nonPilotInvite);
    const before = delivered.length;
    const refused = await visitor.visit("/buyer/code", {
      t: csrf(entry.html), email: outside.email, invite: nonPilotInvite.split("/").pop()!,
    });
    const unknown = await visitor.visit("/buyer/code", {
      t: csrf(entry.html), email: "absent-from-pilot@example.test", invite: nonPilotInvite.split("/").pop()!,
    });
    expect([refused.res.status, refused.html]).toEqual([unknown.res.status, unknown.html]);
    expect(delivered.length).toBe(before);
    const admitted = await signIn(pilot);
    expect((await admitted.visit("/buyer")).html).toContain(pilot.code);
    process.env.UNIFIED_BUYER_PORTAL = `buyer:${pilot.id}:${Buffer.from(outside.code_hash).toString("hex")}`;
    expect((await admitted.visit("/buyer")).html).not.toContain(pilot.code);
    process.env.UNIFIED_BUYER_PORTAL = scope;
    db().query("DELETE FROM setups WHERE buyer_id = ?").run(pilot.id);
    db().query("DELETE FROM buyers WHERE id = ?").run(pilot.id);
    const replacement = fixture("replacement");
    expect(replacement.id).toBe(pilot.id);
    const mailCount = delivered.length;
    await requestCode(browser(), replacement.email);
    expect(delivered.length).toBe(mailCount);
    process.env.UNIFIED_BUYER_PORTAL = `buyer:${pilot.id}`;
    expect(await buyerPortalRoute(new Request(site + "/buyer"), "fixture", deps)).toBeNull();
  } finally { process.env.UNIFIED_BUYER_PORTAL = "1"; }
});

test("the authenticated sales toolkit serves the six original downloads with the signed-in buyer's brand", async () => {
  const b = fixture("kit");
  saveLaunchPlan(b.id, { brand: "Harbor & Co", domain: "", website: "", websiteState: "pending" }, "fixture");
  expect((await browser().visit("/buyer/sales-kit/outreach-templates.txt")).res.status).toBe(403);
  const owner = await signIn(b);
  expect((await owner.visit("/buyer")).html).toContain('href="/buyer/sales-kit"');
  const kit = await owner.visit("/buyer/sales-kit");
  const embed = "https://www.loom.com/embed/9351d9496349412a9f5ee2931ba7c112";
  const share = embed.replace("/embed/", "/share/");
  for (const path of ["/buyer/sales-kit", "/buyer/training"]) {
    const visitor = await browser().visit(path);
    expect(visitor.res.status).toBe(403);
    expect(visitor.html).not.toContain(embed);
    expect(visitor.res.headers.get("content-security-policy")).not.toContain("frame-src");
    const signed = await owner.visit(path);
    expect(signed.html).toContain(`src="${embed}"`);
    expect(signed.html).toContain(`href="${share}"`);
    expect(signed.html).toContain('referrerpolicy="no-referrer"');
    expect(signed.res.headers.get("content-security-policy")).toContain("frame-src " + embed);
  }
  expect((await owner.visit("/buyer")).res.headers.get("content-security-policy")).not.toContain("frame-src");
  expect(kit.html).toContain("Your first seven days");
  expect(kit.html).toContain("Day 7");
  expect(kit.html).toContain("Choose who to help.");
  expect(kit.html).toContain("Hi, I’m with Harbor &amp; Co");
  for (const filename of ["prospect-list.csv", "sales-tracker.csv", "pricing-worksheet.csv", "outreach-templates.txt", "demo-and-objections.txt", "customer-onboarding.txt"]) {
    expect(kit.html).toContain('href="/buyer/sales-kit/' + filename + '"');
    const file = await owner.visit("/buyer/sales-kit/" + filename);
    expect(file.res.status).toBe(200);
    expect(file.res.headers.get("content-disposition")).toContain(filename);
    expect(file.res.headers.get("content-security-policy")).not.toContain("frame-src");
    if (filename === "outreach-templates.txt") expect(file.html).toContain("I run Harbor & Co");
    if (filename === "pricing-worksheet.csv") expect(file.html).toContain("=SUM(B2:E2)");
  }
  expect((await owner.visit("/buyer/sales-kit/missing.csv")).res.status).toBe(404);
});

test("buyer support shares the Sage admin desk while preserving private conversations and closed requests", async () => {
  const t = await import("../tickets");
  const original = t.ticketHooks.notifyNewTicket;
  const alerts: { id: number; buyerId: number; subject: string }[] = [];
  t.ticketHooks.notifyNewTicket = async (ticket) => { alerts.push(ticket); };
  try {
    const b = fixture("support-private"), stranger = fixture("support-stranger");
    const client = await signIn(b), other = await signIn(stranger), anonymous = browser();
    expect((await client.visit("/buyer")).html).toContain('href="/buyer/support"');
    expect((await anonymous.visit("/buyer/support")).res.status).toBe(403);
    const start = await client.visit("/buyer/support?topic=name");
    expect(start.html).toContain('value="Help choosing my business name"');
    expect(start.html).toContain("No support requests yet");
    const valid = { t: csrf(start.html), subject: "Fixture launch <script>", message: "Please check my launch.\nToken=fixture-secret" };
    expect((await client.visit("/buyer/support", valid, "https://wrong.example.test")).res.status).toBe(403);
    expect((await client.visit("/buyer/support", { ...valid, t: "invalid" })).res.status).toBe(403);
    expect((await client.visit("/buyer/support", { ...valid, message: "  " })).res.status).toBe(400);
    expect((await client.visit("/buyer/support", { ...valid, message: "x".repeat(751) })).res.status).toBe(400);
    expect(alerts).toHaveLength(0);
    const created = await client.visit("/buyer/support", valid);
    expect(created.res.status).toBe(303);
    expect(created.location).toMatch(/^\/buyer\/support\/\d+$/);
    const id = Number(created.location!.split("/").at(-1));
    expect(alerts).toEqual([{ id, buyerId: b.id, subject: valid.subject }]);
    const thread = await client.visit(created.location!);
    expect(thread.html).toContain("Fixture launch &lt;script&gt;");
    expect(thread.html).toContain("Please check my launch.<br>Token=[hidden]");
    expect(thread.html).not.toContain("fixture-secret");
    expect((await client.visit("/buyer/support")).html).toContain(created.location!);
    expect((await other.visit("/buyer/support")).html).not.toContain("Fixture launch");
    const refused = await other.visit(created.location!);
    expect(refused.res.status).toBe(404);
    expect(refused.html).not.toContain("Fixture launch");
    expect((await other.visit(created.location! + "/reply", { t: csrf((await other.visit("/buyer")).html), message: "Unrelated" })).res.status).toBe(404);
    expect((await anonymous.visit(created.location!)).res.status).toBe(403);

    const row = t.ticketById(id)!;
    expect(row).toMatchObject({ buyer_id: b.id, source: "portal", status: "open" });
    expect(t.listTickets("open", b.id).map(x => x.id)).toEqual([id]);
    expect(t.ticketsListHtml("open")).toContain("Buyer portal");
    expect(t.ticketViewHtml(row, "fixture-csrf")).toContain("Your reply appears in their private support desk");
    expect(t.replyToTicket(id, "fixture-operator@example.test", "Launch support reply")).toEqual({ ok: true });
    const replied = await client.visit(created.location!);
    expect(replied.html).toContain("Launch support reply");
    expect(replied.html).toContain("Waiting for your reply");
    expect(replied.html).not.toContain("fixture-operator");
    expect((await client.visit(created.location! + "/reply", { t: csrf(replied.html), message: "Thanks, checking now." })).location).toBe(created.location!);
    expect(t.ticketById(id)?.status).toBe("open");
    expect(t.messagesOf(id)).toHaveLength(3);
    expect(t.setTicketStatus(id, "closed")).toBe(true);
    const closed = await client.visit(created.location!);
    expect(closed.html).toContain("This request is closed");
    expect(closed.html).not.toContain("Send reply");
    expect((await client.visit(created.location! + "/reply", { t: csrf(replied.html), message: "Should not be written" })).res.status).toBe(409);
    expect(t.messagesOf(id)).toHaveLength(3);
    expect(t.setTicketStatus(id, "open")).toBe(true);
    expect((await client.visit(created.location!)).html).toContain("Send reply");
    // Portal work lives in the support desk, never in the installed app's sync feed.
    expect(t.ticketUpdates(b.id, 0).items).toHaveLength(0);

    const appTicket = await t.receiveTicket(b.id, JSON.stringify({
      ticket: { id: "e8edee33-1077-45d9-9647-7db68a46417f", subject: "Legacy app private request" },
      messages: [{ id: "994b0e10-988e-4dee-8acb-beb89a1d7b30", body: "Legacy app private message" }],
    }));
    expect(appTicket.status).toBe(200);
    expect((await client.visit("/buyer/support")).html).not.toContain("Legacy app private");
    expect((await client.visit("/buyer/support/" + appTicket.body.ticketId)).res.status).toBe(404);
    revokeBuyer(b.id);
    expect((await client.visit(created.location!)).res.status).toBe(403);
    expect((await client.visit(created.location! + "/reply", { t: csrf(replied.html), message: "Revoked" })).res.status).toBe(403);
  } finally { t.ticketHooks.notifyNewTicket = original; }
});

test("handover verification requires the independent checks, published website, dashboard and business contact", async () => {
  const r = await import("../launch-review");
  const b = fixture("handover-review");
  const another = fixture("handover-unrelated");
  const actor = "fixture-operator@example.test";
  const edit = (mode: string, fields: Record<string, string> = {}, revision = r.launchReview(b.id).revision) =>
    r.editLaunchReview(b.id, { reviewRevision: revision, mode, ...fields }, actor);
  const all = Object.fromEntries(r.launchChecks.map(c => ["check-" + c.id, "1"]));
  const verify = () => edit("checks", { ...all, verified: "1" });
  expect(r.launchReview(b.id).verified).toBe(false);
  expect(verify()).toMatchObject({ ok: false, status: 409 });
  expect(edit("contact", { contactEmail: "bad@example.test,other@example.test" })).toMatchObject({ ok: false, status: 400 });
  expect(edit("contact", { contactEmail: "public@example.test" })).toEqual({ ok: true });
  expect(findBuyer(b.code)?.email).toBe(b.email);
  expect(r.launchReview(another.id).contactEmail).toBe("");
  expect(verify()).toMatchObject({ ok: false, status: 409 });
  const plan = { brand: "Handover business", domain: "handover.example.test", website: "https://handover.example.test/", websiteState: "published" as const };
  saveLaunchPlan(b.id, plan, actor);
  updateSetup(b.id, s => { s.phase = "done"; s.step = "done"; s.resultUrl = "https://app.handover.example.test"; });
  expect(r.launchReview(b.id).blocked).toBe("");
  expect(edit("checks", { "check-hosting": "1", verified: "1" })).toMatchObject({ ok: false, status: 400 });
  expect(edit("checks", { "check-hosting": "1" })).toEqual({ ok: true });
  expect(r.launchReview(b.id).checks).toEqual(["hosting"]);
  expect(r.launchReview(b.id).verified).toBe(false);
  const stale = r.launchReview(b.id).revision;
  expect(verify()).toEqual({ ok: true });
  expect(r.launchReview(b.id).verified).toBe(true);
  expect(r.launchReviewAdminHtml(b.id, "fixture-csrf")).toContain("Launch checks · 7 of 7");
  expect(edit("contact", { contactEmail: "changed@example.test" }, stale)).toMatchObject({ ok: false, status: 409 });

  // Identical saves keep the attestations, but even a temporary change to a persisted launch detail clears them.
  saveLaunchPlan(b.id, plan, actor);
  expect(r.launchReview(b.id).verified).toBe(true);
  saveLaunchPlan(b.id, { ...plan, brand: "Different business" }, actor);
  expect(r.launchReview(b.id).verified).toBe(false);
  saveLaunchPlan(b.id, plan, actor);
  expect(r.launchReview(b.id).checks).toEqual([]);
  expect(verify()).toEqual({ ok: true });
  updateSetup(b.id, s => { s.resultUrl = "https://changed.handover.example.test"; });
  expect(r.launchReview(b.id).verified).toBe(false);
  updateSetup(b.id, s => { s.resultUrl = "https://app.handover.example.test"; });
  expect(r.launchReview(b.id).checks).toEqual([]);
  expect(verify()).toEqual({ ok: true });

  const client = await signIn(b);
  const home = await client.visit("/buyer");
  expect(home.html).toContain("Launch handover verified by your launch team");
  expect(home.html).toContain('value="public@example.test"');
  const revision = /name="reviewRevision" value="([^"]+)"/.exec(home.html)![1];
  const post = { t: csrf(home.html), reviewRevision: revision, contactEmail: "buyer-public@example.test", mode: "checks", verified: "1", ...all, buyerId: String(another.id) };
  expect((await client.visit("/buyer/contact-email", post, "https://elsewhere.example.test")).res.status).toBe(403);
  expect((await client.visit("/buyer/contact-email", { ...post, t: "invalid" })).res.status).toBe(403);
  expect((await client.visit("/buyer/contact-email", post)).res.status).toBe(303);
  expect(r.launchReview(b.id).contactEmail).toBe("buyer-public@example.test");
  expect(r.launchReview(b.id).checks).toEqual([]);
  expect(r.launchReview(b.id).verified).toBe(false);
  expect(r.launchReview(another.id).contactEmail).toBe("");
  expect(findBuyer(b.code)?.email).toBe(b.email);
  expect((await client.visit("/buyer/contact-email", post)).res.status).toBe(409);
  expect((await client.visit("/buyer")).html).toContain("Final verification is pending");
});

test("training, packages and website routes require an eligible signed-in buyer and isolate private drafts", async () => {
  const training = await import("../training");
  const sales = await import("../sales-offers");
  const b = fixture("portal-resources"), other = fixture("portal-resources-other");
  saveLaunchPlan(b.id, { brand: "Fixture Resources Voice", domain: "resources.example.test", website: "", websiteState: "pending" }, "fixture");
  saveLaunchPlan(other.id, { brand: "Separate Workspace Voice", domain: "other-resources.example.test", website: "", websiteState: "pending" }, "fixture");
  const video = training.addTrainingVideo({ title: "Fixture learning video", description: "A synthetic walkthrough", url: "https://training.example.test/walkthrough" });
  if (!video.ok) throw new Error(video.message);
  const paths = ["/buyer/training", "/buyer/packages", "/buyer/website", "/buyer/website/preview?preset=ava", "/buyer/website/download?preset=ava", "/buyer/training/" + video.id];
  const anonymous = browser();
  const client = await signIn(b), otherClient = await signIn(other);
  try {
    for (const path of paths) expect((await anonymous.visit(path)).res.status).toBe(403);
    const library = await client.visit("/buyer/training");
    expect(library.res.status).toBe(200);
    expect(library.html).toContain("Six short guides");
    expect(library.html).toContain("Fixture learning video");
    expect(library.html).toContain("/buyer/training/" + video.id);
    const watch = await client.visit("/buyer/training/" + video.id);
    expect(watch.res.status).toBe(200);
    expect(watch.html).toContain("https://training.example.test/walkthrough");
    expect((await client.visit("/buyer/training/11111111-1111-4111-8111-111111111111")).res.status).toBe(404);

    const packages = await client.visit("/buyer/packages");
    expect(packages.res.status).toBe(200);
    expect(packages.html).toContain("Your agency sales packages");
    const input = (name: string, html: string) => new RegExp('name="' + name + '" value="([^"]+)"').exec(html)![1];
    const offerFields: Record<string, string> = Object.fromEntries(Array.from({ length: 12 }, (_, i) =>
      ["name", "price", "includes"].map(field => [field + "-" + i, ""])).flat());
    Object.assign(offerFields, { "name-0": "Fixture custom package", "price-0": "A$275/month", "includes-0": "Customer enquiries" });
    const save = { ...offerFields, t: csrf(packages.html), offerAction: "save", revision: input("revision", packages.html),
      inherited: input("inherited", packages.html), buyerId: String(other.id) };
    expect((await anonymous.visit("/buyer/packages", save)).res.status).toBe(403);
    expect((await client.visit("/buyer/packages", save, "https://wrong.example.test")).res.status).toBe(403);
    expect((await client.visit("/buyer/packages", { ...save, t: "invalid" })).res.status).toBe(403);
    expect(sales.readSalesOffer(db(), b.id).inherited).toBe(true);
    expect((await client.visit("/buyer/packages", save)).location).toBe("/buyer/packages");
    expect((await client.visit("/buyer/packages", save)).res.status).toBe(409);
    expect(sales.readSalesOffer(db(), b.id).packages).toEqual([{ name: "Fixture custom package", price: "A$275/month", includes: "Customer enquiries" }]);
    expect(sales.readSalesOffer(db(), other.id).inherited).toBe(true);
    expect((await otherClient.visit("/buyer/packages")).html).not.toContain("Fixture custom package");

    const website = await client.visit("/buyer/website");
    expect(website.res.status).toBe(200);
    expect(website.html).toContain("Fixture Resources Voice");
    const preview = await client.visit("/buyer/website/preview?preset=ava&buyerId=" + other.id);
    expect(preview.res.status).toBe(200);
    expect(preview.res.headers.get("content-security-policy")).toContain("sandbox");
    expect(preview.html).toContain("Fixture Resources Voice");
    expect(preview.html).not.toContain("Separate Workspace Voice");
    expect(preview.html).not.toContain(b.email);
    expect(preview.html).not.toContain(b.code);
    expect(preview.html).not.toContain("Fixture custom package"); // Private draft, not publication.
    const current = await client.visit("/buyer/packages");
    const publish = { t: csrf(current.html), offerAction: "publish", revision: input("revision", current.html),
      inherited: input("inherited", current.html), websiteRevision: input("websiteRevision", current.html) };
    expect((await client.visit("/buyer/packages", publish)).location).toBe("/buyer/packages");
    expect((await client.visit("/buyer/website/preview?preset=ava")).html).toContain("Fixture custom package");
    expect((await otherClient.visit("/buyer/website/preview?preset=ava")).html).not.toContain("Fixture custom package");
    const download = await client.visit("/buyer/website/download?preset=ava");
    expect(download.res.status).toBe(200);
    expect(download.res.headers.get("content-type")).toContain("application/zip");
    expect(download.res.headers.get("content-disposition")).toContain("attachment");
    expect(download.html).toContain("index.html"); // Standalone one-entry ZIP uses the uncompressed document.
    expect(download.html).toContain("Fixture Resources Voice");
    expect(download.html).not.toContain(b.code);
    expect(download.html).not.toContain(b.email);
    expect((await client.visit("/buyer/website/preview?preset=not-real")).res.status).toBe(404);

    revokeBuyer(b.id);
    for (const path of paths) expect((await client.visit(path)).res.status).toBe(403);
    expect((await client.visit("/buyer/packages", publish)).res.status).toBe(403);
  } finally { training.removeTrainingVideo(video.id); }
});
