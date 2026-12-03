import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Buyer } from "../lib";

const mode = process.env.STAGE_ONE_MODE;
if (mode === "off") delete process.env.UNIFIED_LAUNCH_PLANNING;
const first = "first@example.test", second = "second@example.test";
const shared = "fixture shared password", own = "fixture personal first", other = "fixture personal second";
const dir = mkdtempSync(join(tmpdir(), "launch-admin-"));
process.env.DATA_DIR = dir;
process.env.ADMIN_EMAILS = [first, second].join(",");
process.env.ADMIN_PASSWORD_HASH = mode === "links-only" ? "" : await Bun.password.hash(shared);
process.env.SETUP_SECRET_KEY = Buffer.alloc(32, 6).toString("base64");
process.env.SITE_URL = "https://setup.example.test";
process.env.SITE_SMTP_URL = "smtp://127.0.0.1:1";
process.env.SITE_MAIL_FROM = "setup@example.test";
const mail: { to: string; text: string }[] = [];
const { mailDeps } = await import("../mailer");
mailDeps.deliver = async (_smtp, message) => { mail.push(message); };

const { adminRoute, newAdminLink } = await import("../admin-web");
const { db, addBuyer } = await import("../lib");
const { getSetup, updateSetup, putSecret } = await import("../store");
const { actions } = await import("../setup");
const { wizardPage } = await import("../wizard");
const { importLaunchLinks } = await import("../launch-import");
const { createForPortalBuyer, twinProvision } = await import("../twin-portal");
const { cleanSnapshot, storeSnapshot, newSyncToken } = await import("../sync");
const { getLaunchPlan, launchRecord } = await import("../launch-planning");
const { personalHash, verifyOperator } = await import("../operator-auth");
afterAll(() => { db().close(); rmSync(dir, { recursive: true, force: true }); });

let request = 0;
async function route(path: string, cookie = "", form?: Record<string, string>) {
  const url = new URL(path, process.env.SITE_URL);
  const req = new Request(url.href, { method: form ? "POST" : "GET", headers: { cookie } });
  return adminRoute(req, url, {
    ip: `fixture-${++request}`, sameOrigin: () => true, readForm: async () => form ?? {},
    html: (body, status = 200) => new Response(body, { status }),
    redirect: (to, extra) => new Response(null, { status: 303, headers: { Location: to, ...extra } }),
  });
}
const login = (email: string, password: string) => route("/admin/login", "", { email, password });
async function session(response: Response) {
  expect(response.status).toBe(303);
  const cookie = response.headers.get("Set-Cookie")!.split(";")[0];
  const html = await (await route("/admin", cookie)).text();
  return { cookie, t: html.match(/name="t" value="([^"]+)"/)![1] };
}
async function linkSession(email: string, viaInbox = false) {
  let path: string;
  if (viaInbox) {
    const count = mail.length;
    expect((await route("/admin/forgot", "", { email })).status).toBe(200);
    expect(mail).toHaveLength(count + 1);
    expect(mail[count].to).toBe(email);
    path = mail[count].text.match(/\/admin\/login\/[A-Za-z0-9_-]{43}/)![0];
  } else {
    path = new URL(newAdminLink(email)).pathname;
  }
  expect((await route(path)).status).toBe(200);
  const s = await session(await route(path, "", {}));
  expect((await route(path, "", {})).status).toBe(410);
  return s;
}
const active = async (cookie: string) => (await route("/admin/alerts/live", cookie)).status === 200;
const setPassword = (s: {cookie: string; t: string}, password: string) => route("/admin/password", s.cookie, { t: s.t, password });
const schema = () => db().query("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as {name: string}[];

if (mode === "off") {
  test("flag off keeps both sign-in paths and legacy actions with no new surface or tables", async () => {
    const a = await session(await login(first, shared));
    const b = await linkSession(second);
    const created = await route("/admin/buyers", a.cookie, { t: a.t, name: "Example", owner: "Owner",
      email: "owner@example.test", launchBrand: "Ignored brand" });
    expect(created.status).toBe(200);
    const agency = db().query("SELECT * FROM buyers").get() as Buyer;
    const base = `/admin/b/${agency.id}`;
    for (const path of ["/admin", base, "/admin/settings"]) {
      const html = await (await route(path, b.cookie)).text();
      for (const text of ["launchBrand", "launchDomain", "launchWebsite", "Launch progress", "Personal password",
        "/admin/password", "Operator activity", "Needs review", 'name="requestId"']) expect(html).not.toContain(text);
    }
    expect((await route("/admin/password", b.cookie)).status).toBe(404);
    expect((await setPassword(b, other)).status).toBe(404);
    await route(base + "/launch-plan", b.cookie, { t: b.t, launchBrand: "Ignored" });
    expect(wizardPage(agency, getSetup(agency.id), agency.code, "fixture", "brand")).not.toContain("Ignored brand");
    await actions.start(agency, {});
    expect(await actions.brand(agency, { productName: "L".repeat(61), ownerEmail: agency.email })).toBeNull();
    expect(getSetup(agency.id).brand?.productName).toBe("L".repeat(60));
    expect((await route(base + "/revoke", b.cookie, { t: b.t })).headers.get("location")).toContain("m=revoked");
    expect(schema().map(r => r.name).join(" ")).not.toMatch(/agency_launch|twin_launch|admin_action|admin_operator|agency_create_requests/);
  });
} else if (mode === "links-only") {
  test("both operators can enroll and recover when no shared hash exists", async () => {
    for (const [email, password] of [[first, own], [second, other]]) {
      const viaMail = await linkSession(email, true);
      expect((await setPassword(viaMail, password)).status).toBe(200);
      expect((await login(email, password)).status).toBe(303);
      expect(await active((await linkSession(email)).cookie)).toBe(true);
      expect((await login(email, shared)).status).toBe(401);
    }
  }, 30_000);
} else {
  test("only one-time-link sessions enroll; each password change ends only that operator's other sessions", async () => {
    const a = await session(await login(first, shared));
    const b = await session(await login(second, shared));
    expect((await setPassword(a, own)).status).toBe(400);
    const proof = await linkSession(first, true);
    expect((await setPassword(proof, shared)).status).toBe(400);
    expect((await setPassword(proof, "short")).status).toBe(400);
    expect((await route("/admin/password", proof.cookie, { password: own, t: "wrong" })).status).toBe(403);
    expect((await setPassword(proof, own)).status).toBe(200);
    expect(await active(a.cookie)).toBe(false);
    expect(await active(proof.cookie)).toBe(true);
    expect(await active(b.cookie)).toBe(true);
    expect(await Bun.password.verify(own, personalHash(first)!)).toBe(true);
    expect((await login(first, shared)).status).toBe(401);
    expect((await login(second, shared)).status).toBe(303);
    const firstPersonal = await session(await login(first.toUpperCase(), own));
    expect((await setPassword(firstPersonal, other)).status).toBe(400);
    expect((await setPassword(await linkSession(second, true), other)).status).toBe(200);
    const secondPersonal = await session(await login(second, other));
    expect(await active(b.cookie)).toBe(false);
    expect((await login(second, own)).status).toBe(401);
    expect((await login(first, other)).status).toBe(401);
    expect((await login(second, shared)).status).toBe(401);
    const reset = await linkSession(first, true);
    expect((await setPassword(reset, own + " reset")).status).toBe(200);
    expect(await active(proof.cookie)).toBe(false);
    expect(await active(firstPersonal.cookie)).toBe(false);
    expect(await active(secondPersonal.cookie)).toBe(true);
    expect((await login(first, own)).status).toBe(401);
    expect((await login(first, own + " reset")).status).toBe(303);
    const endDuringRollback = await linkSession(second);
    process.env.UNIFIED_LAUNCH_PLANNING = "0";
    try {
      const rollback = await session(await login(second, shared));
      const oldLink = await linkSession(first);
      expect(await active(secondPersonal.cookie)).toBe(true);
      expect((await route("/admin/logout", endDuringRollback.cookie, { t: endDuringRollback.t })).status).toBe(303);
      const count = () => db().query("SELECT count(*) AS n FROM admin_action_results").get();
      const before = count();
      const agency = addBuyer("Rollback fixture", "rollback@example.test");
      await route(`/admin/b/${agency.id}/revoke`, rollback.cookie, { t: rollback.t });
      expect(count()).toEqual(before);
      expect(await (await route(`/admin/b/${agency.id}`, rollback.cookie)).text()).not.toContain("Operator activity");
      process.env.UNIFIED_LAUNCH_PLANNING = "1";
      expect(await active(rollback.cookie)).toBe(false);
      expect(await active(oldLink.cookie)).toBe(false);
      expect(await active(secondPersonal.cookie)).toBe(true);
      expect(await active(endDuringRollback.cookie)).toBe(false);
      expect(await active(firstPersonal.cookie)).toBe(false);
      process.env.UNIFIED_LAUNCH_PLANNING = "0";
      expect(await active(rollback.cookie)).toBe(false);
    } finally { process.env.UNIFIED_LAUNCH_PLANNING = "1"; }
  }, 30_000);

  test("failed logins use the same verification work, including prototype-like and invalid addresses", async () => {
    const hash = personalHash(first) ?? await Bun.password.hash(own, { algorithm: "argon2id", memoryCost: 65536, timeCost: 2 });
    const longest = "A".repeat(200);
    const check = async (value: string) => value === longest;
    expect(await verifyOperator(longest, hash, "", check)).toBe(true);
    expect(await verifyOperator(longest + "X", hash, "", check)).toBe(false);
    for (const sharedHash of ["", process.env.ADMIN_PASSWORD_HASH!]) {
      const passes: string[][] = [];
      for (const candidate of [null, hash]) {
        const costs: string[] = [];
        expect(await verifyOperator("wrong", candidate, sharedHash, async (password, encoded) => {
          expect(typeof password).toBe("string");
          expect(typeof encoded).toBe("string");
          const valid = await Bun.password.verify(password, encoded);
          // A malformed dummy would reject immediately and never contribute this pass.
          costs.push(encoded.split("$").slice(1, 4).join("$"));
          return valid;
        })).toBe(false);
        passes.push(costs);
      }
      expect(passes[0]).toHaveLength(sharedHash ? 2 : 1);
      expect(passes[0]).toEqual(passes[1]);
    }
    for (const email of ["constructor", "__proto__", "nobody@example.test", {} as unknown as string])
      expect((await login(email, shared)).status).toBe(401);
  }, 30_000);
}

if (mode === "on") {
  test("create once, prefill the real wizard and show the same progress and next action on both admin views", async () => {
    const a = await linkSession(first);
    const home = await (await route("/admin", a.cookie)).text();
    const requestId = home.match(/name="requestId" value="([^"]+)"/)![1];
    const form = { t: a.t, requestId, name: "Fixture agency", owner: "Fixture owner", email: "owner@example.test",
      launchBrand: "B".repeat(60), launchDomain: "agency.example.test", launchWebsite: "https://agency.example.test/", launchWebsiteState: "building" };
    expect(home).toContain('name="launchBrand" maxlength="60"');
    expect((await route("/admin/buyers", a.cookie, { ...form, launchBrand: form.launchBrand + "X" })).status).toBe(400);
    expect(db().query("SELECT id FROM buyers WHERE email=?").get(form.email)).toBeNull();
    for (let i = 0; i < 2; i++) expect((await route("/admin/buyers", a.cookie, form)).status).toBe(200);
    const rows = db().query("SELECT * FROM buyers WHERE email = ?").all(form.email) as Buyer[];
    expect(rows).toHaveLength(1);
    const b = rows[0];
    expect(b.invited_at).toBeNull();
    const base = `/admin/b/${b.id}`;
    expect((await route(base + "/launch-plan", a.cookie, { t: a.t, launchBrand: form.launchBrand + "X" })).status).toBe(400);
    expect(getLaunchPlan(b.id)).toEqual(launchRecord(b.id).plan);
    expect(getLaunchPlan(-1)).toMatchObject({ brand: "", website: "", domain: "", websiteState: "pending" });
    const progress = (html: string) => html.match(/<dl class="launch-progress">[\s\S]*?<\/dl>\s*<p class="launch-next">[^]*?<\/p>/)![0];
    const listPage = await (await route("/admin", a.cookie)).text();
    expect(listPage).not.toContain("launch-progress"); // The list is one short row: the full progress is on the agency's page.
    expect(listPage).toContain(`href="${base}/email"`);
    const list = progress(await (await route(base, a.cookie)).text());
    for (const field of ["Not invited yet", "welcome", form.launchBrand, "In build", form.launchWebsite, form.launchDomain,
      "Installed", "Last check-in", "No existing setup link", base + "/email"]) expect(list).toContain(field);
    const s = getSetup(b.id);
    const brand = wizardPage(b, s, b.code, "fixture", "brand");
    for (const value of [form.owner, form.email, form.launchBrand, form.launchWebsite]) expect(brand).toContain(value);
    expect(wizardPage(b, s, b.code, "fixture", "domain")).toContain(`value="${form.launchDomain}"`);
    await actions.start(b, {});
    expect((await actions.brand(b, { productName: form.launchBrand + "X", ownerEmail: form.email }))?.kind).toBe("err");
    expect(await actions.brand(b, { ownerName: form.owner, ownerEmail: form.email })).toBeNull();
    expect(getSetup(b.id).brand?.productName).toBe(form.launchBrand);
    expect(getSetup(b.id).brand?.deferred).not.toBe(true);
    const overview = await (await route(base, a.cookie)).text();
    const revision = overview.match(/name="revision" value="([^"]+)"/)![1];
    expect((await route(base + "/launch-plan", a.cookie, { t: a.t, revision, launchWebsiteState: "published" })).status).toBe(303);
    expect((await route(base + "/launch-plan", a.cookie, { t: a.t, revision, launchBrand: "Stale edit" })).status).toBe(409);
    const old = launchRecord(b.id).plan;
    db().exec(`CREATE TEMP TRIGGER fail_plan BEFORE UPDATE ON agency_launch_plan
      BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
    try {
      await expect(route(base + "/launch-plan", a.cookie, { t: a.t, launchBrand: "Partial change" })).rejects.toThrow();
      expect(launchRecord(b.id).plan).toEqual(old);
      expect(db().query("SELECT ok FROM admin_action_results WHERE buyer_id=? ORDER BY id DESC LIMIT 1").get(b.id)).toEqual({ ok: 0 });
    } finally { db().exec("DROP TRIGGER fail_plan"); }
  });

  test("an overlong brand stored by an earlier build needs correction before the wizard can use it", async () => {
    const a = await linkSession(first);
    const b = addBuyer("Legacy brand fixture", "legacy-brand@example.test");
    const path = `/admin/b/${b.id}`;
    await route(path + "/launch-plan", a.cookie, { t: a.t, launchBrand: "Original brand" });
    db().query("UPDATE agency_launch_brand SET brand=? WHERE buyer_id=?").run("B".repeat(61), b.id);
    expect(getLaunchPlan(b.id).brand).toBe("");
    expect(await (await route(path, a.cookie)).text()).toContain("Review brand");
    await actions.start(b, {});
    expect(await actions.brand(b, { ownerEmail: b.email })).toBeNull();
    expect(getSetup(b.id).brand?.deferred).toBe(true);
    expect((await route(path + "/launch-plan", a.cookie, { t: a.t, launchBrand: "Corrected" })).status).toBe(303);
    expect(getLaunchPlan(b.id).brand).toBe("Corrected");
  });

  test("outcomes identify the actor and agency for successes, validation errors, redirects and thrown actions", async () => {
    const a = await linkSession(first), b = await linkSession(second);
    const agency = addBuyer("Audit fixture", "audit@example.test");
    const path = `/admin/b/${agency.id}`;
    expect((await route(path + "/launch-plan", a.cookie, { t: a.t, launchBrand: "Private form content" })).status).toBe(303);
    expect((await route(path + "/launch-plan", b.cookie, { t: b.t, launchWebsite: "invalid" })).status).toBe(400);
    expect((await route(path + "/push-update", b.cookie, { t: b.t })).headers.get("location")).toContain("push-unknown");
    expect((await route(path + "/assist/brand", a.cookie, { t: a.t, ownerEmail: "bad" })).status).toBe(303);
    const deliver = mailDeps.deliver;
    mailDeps.deliver = async () => { throw new Error("fixture mail outage"); };
    try {
      // The fallback renders a private copy link with HTTP 200 although delivery failed.
      expect((await route(path + "/assist/invite", b.cookie, { t: b.t })).status).toBe(200);
    } finally { mailDeps.deliver = deliver; }
    const ticket = db().query(`INSERT INTO tickets(buyer_id, app_id, subject, created_at, updated_at)
      VALUES (?, 'fixture', 'Private subject', ?, ?)`).run(agency.id, agency.created_at, agency.created_at);
    await route(`/admin/tickets/${ticket.lastInsertRowid}/reply`, a.cookie, { t: a.t, body: "Private reply" });
    const rows = db().query("SELECT actor, action, ok FROM admin_action_results WHERE buyer_id = ? ORDER BY id").all(agency.id);
    expect(rows).toEqual([
      { actor: first, action: "launch-plan", ok: 1 }, { actor: second, action: "launch-plan", ok: 0 },
      { actor: second, action: "push-update", ok: 0 }, { actor: first, action: "Setup / brand", ok: 0 },
      { actor: second, action: "Setup / invite", ok: 0 }, { actor: first, action: "Reply to ticket", ok: 1 },
    ]);
    for (const secret of [a.t, a.cookie.slice(3), agency.code, "Private form content", "Private subject", "Private reply", own, "/setup/"])
      expect(JSON.stringify(db().query("SELECT * FROM admin_action_results").all())).not.toContain(secret);
    const page = await (await route(path, b.cookie)).text();
    for (const label of ["Operator activity", first, second, "Succeeded", "Failed"]) expect(page).toContain(label);
    const fresh = addBuyer("Other fixture", "other@example.test");
    expect(await (await route(`/admin/b/${fresh.id}`, a.cookie)).text()).toContain("No actions recorded yet.");
    db().exec(`CREATE TEMP TRIGGER fail_audit BEFORE INSERT ON admin_action_results
      BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END;
      CREATE TEMP TRIGGER fail_support BEFORE INSERT ON support_log
      BEGIN SELECT RAISE(ABORT, 'support log unavailable'); END`);
    try {
      expect((await route(path + "/revoke", b.cookie, { t: b.t })).status).toBe(303);
      expect((db().query("SELECT revoked_at FROM buyers WHERE id=?").get(agency.id) as Buyer).revoked_at).toBeTruthy();
    } finally { db().exec("DROP TRIGGER fail_audit; DROP TRIGGER fail_support"); }
  });

  test("untouched pending fields follow Twin while edited fields and legacy plans stay authoritative", async () => {
    const a = await linkSession(first);
    const email = "pending@example.test";
    await route("/admin/buyers", a.cookie, { t: a.t, name: "Pending fixture", owner: "Owner", email, launchBrand: "Prepared brand" });
    const agency = db().query("SELECT * FROM buyers WHERE email=?").get(email) as Buyer;
    const twin = crypto.randomUUID();
    const input = { buyers: [{ id: twin, brand: "Source brand", domain: "pending.example.test", website: "https://pending.example.test/" }],
      reviewedLinks: [{ portalId: twin, sageId: agency.id }] };
    importLaunchLinks(db(), input, true);
    expect(launchRecord(agency.id).plan).toMatchObject({ brand: "Prepared brand", domain: "pending.example.test", website: input.buyers[0].website });
    await route(`/admin/b/${agency.id}/launch-plan`, a.cookie, { t: a.t, launchDomain: "" });
    input.buyers[0].website = "https://revised.example.test/";
    importLaunchLinks(db(), input, true);
    expect(launchRecord(agency.id).plan).toMatchObject({ brand: "Prepared brand", domain: "", website: input.buyers[0].website });
    // A prototype installer only updates agency_launch_plan. Its edit must
    // survive switching back even though this website previously followed Twin.
    db().query("UPDATE agency_launch_plan SET website=?, website_state='published' WHERE buyer_id=?")
      .run("https://older-edit.example.test/", agency.id);
    expect(getLaunchPlan(agency.id)).toMatchObject({ domain: "", website: "https://older-edit.example.test/", websiteState: "published" });
    expect((await route(`/admin/b/${agency.id}/delete`, a.cookie, { t: a.t })).status).toBe(409);
    expect(launchRecord(agency.id).portalId).toBe(twin);
    // A plan written by the previous release has no ownership row.
    db().query("DELETE FROM agency_launch_overrides WHERE buyer_id=?").run(agency.id);
    expect(launchRecord(agency.id).plan).toMatchObject({ brand: "Prepared brand", domain: "", website: "https://older-edit.example.test/" });
  });

  test("additive import and plan edits preserve original identities, links, settings, tokens and sync data byte for byte", async () => {
    const a = await linkSession(first);
    const twin = "abcdef12-1111-4444-8888-aaaaaaaaaaaa";
    const held = "abcdef12-1111-4444-8888-bbbbbbbbbbbb";
    const identity = { portalBuyerId: twin, name: "Fixture owner", email: "preserve@example.test", brandName: "Original name" };
    const original = createForPortalBuyer(identity);
    const b = db().query("SELECT * FROM buyers WHERE email=?").get(identity.email) as Buyer;
    // Exercise a case-sensitive mapping made by the previous release.
    db().query("UPDATE twin_portal_setups SET portal_buyer_id=? WHERE buyer_id=?").run(twin.toUpperCase(), b.id);
    updateSetup(b.id, s => {
      s.phase = "done"; s.step = "done"; s.resultUrl = "https://app.example.test";
      s.brand = { productName: "Installed brand", ownerEmail: b.email, ownPhoneAccount: true };
      s.firstLogin = { token: "fixture-first-login", at: b.created_at };
    });
    putSecret(b.id, "railway_token", "fixture-provider-token");
    newSyncToken(b.id);
    storeSnapshot(b.id, cleanSnapshot({ v: 1, updates: { enabled: true, available: true, mode: "overnight" } })!);
    db().query("INSERT INTO sync_push(buyer_id, requested_at, requested_by) VALUES (?, ?, ?)").run(b.id, b.created_at, first);
    db().query("INSERT INTO sync_off(buyer_id, at) VALUES (?, ?)").run(b.id, b.created_at);
    const originalTables = schema().map(x => x.name).filter(name =>
      !["agency_launch_plan", "agency_launch_brand", "agency_launch_overrides", "twin_launch_buyers", "admin_action_results"].includes(name));
    const snapshot = () => originalTables.map(name => db().query(`SELECT * FROM "${name}" ORDER BY rowid`).all());
    const before = snapshot();
    const mailBefore = mail.length;
    const input = { buyers: [{ id: twin, brand: { name: "Twin brand", domain: "source.example.test" },
      websiteUrl: "https://source.example.test", status: "ready", inviteState: "accepted",
      inviteCode: "fixture-must-never-be-copied" }, { id: held, brand: "Held fixture", invitationState: "revoked" }] };
    const beforeSchema = schema();
    expect(importLaunchLinks(db(), input).matched).toEqual([{ portalId: twin, sageId: b.id, source: "existing" }]);
    expect(schema()).toEqual(beforeSchema);
    expect(importLaunchLinks(db(), input, true)).toMatchObject({ applied: 0, saved: 2, unmatchedTwin: [held] });
    expect(importLaunchLinks(db(), input, true)).toMatchObject({ applied: 0, saved: 0 });
    // Even a fresh verified claim and a different UUID spelling stay on hold.
    const originalFetch = globalThis.fetch;
    let claims = 0;
    globalThis.fetch = Object.assign(async () => Response.json({ ...identity, portalBuyerId: ++claims === 1 ? held : held.toUpperCase() }),
      { preconnect: originalFetch.preconnect });
    try {
      for (const ticket of ["A".repeat(43), "B".repeat(43)]) {
        const response = await twinProvision(new Request("https://setup.example.test/api/twin/provision", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ticket }),
        }));
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({ code: "needs_review", retryable: false });
      }
      expect(claims).toBe(2);
    } finally { globalThis.fetch = originalFetch; }
    expect(createForPortalBuyer(identity).setupUrl).toBe(original.setupUrl);
    expect(launchRecord(b.id)).toMatchObject({ plan: { brand: "Twin brand", domain: "source.example.test",
      website: "https://source.example.test/" }, twin: { status: "ready", invitation: "accepted" }, linked: true });
    expect(JSON.stringify(db().query("SELECT * FROM twin_launch_buyers").all())).not.toContain("fixture-must-never-be-copied");
    const base = `/admin/b/${b.id}`;
    const list = await (await route("/admin", a.cookie)).text();
    const queue = list.match(/<section class="card" id="twin-review">([\s\S]*?)<\/section>/)![1];
    for (const value of ["<h2>Needs review</h2>", "Held fixture", held, "revoked"]) expect(queue).toContain(value);
    expect(list).toContain("Twin brand");
    const linkedPage = await (await route(base, a.cookie)).text();
    for (const value of ["Twin brand", "accepted", "Linked to this agency"])
      expect(linkedPage).toContain(value);
    expect((await route(base + "/launch-plan", a.cookie, { t: a.t, launchBrand: "Edited brand", launchDomain: "",
      launchWebsite: "https://edited.example.test", launchWebsiteState: "published" })).status).toBe(303);
    const changed = { buyers: [{ id: twin.toUpperCase(), brand: "Updated source", domain: "new.example.test", status: "complete" }] };
    expect(importLaunchLinks(db(), changed, true).saved).toBe(1);
    expect(launchRecord(b.id)).toMatchObject({ plan: { brand: "Edited brand", domain: "", website: "https://edited.example.test/",
      websiteState: "published" }, twin: { brand: "Updated source", invitation: "accepted", status: "complete" } });
    expect(snapshot()).toEqual(before);
    expect(mail.length).toBe(mailBefore);
    const row = db().query("SELECT data FROM setups WHERE buyer_id=?").get(b.id) as {data: string};
    expect(JSON.parse(row.data).brand.productName).toBe("Installed brand");
    // A later explicit review links the held record; no new Sage agency is created.
    const target = addBuyer("Reviewed fixture", "reviewed@example.test");
    const review = { buyers: [{ id: held }], reviewedLinks: [{ portalId: held.toUpperCase(), sageId: target.id }] };
    expect(importLaunchLinks(db(), review, true).applied).toBe(1);
    expect(launchRecord(target.id).twin?.invitation).toBe("revoked");
    expect(await (await route("/admin", a.cookie)).text()).not.toContain('id="twin-review"');
    expect(createForPortalBuyer({ ...identity, portalBuyerId: held, email: target.email }).setupUrl).toEndWith("/setup/" + target.code);
  });
}
