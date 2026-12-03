import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const mode = process.env.ADMIN_FEATURES_MODE;
if (mode === "off") delete process.env.UNIFIED_LAUNCH_PLANNING;
const operator = "operator@example.test", shared = "fixture shared password";
const dir = mkdtempSync(join(tmpdir(), "admin-features-"));
process.env.DATA_DIR = dir;
process.env.ADMIN_EMAILS = operator;
process.env.ADMIN_PASSWORD_HASH = await Bun.password.hash(shared);
process.env.SETUP_SECRET_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.SITE_URL = "https://setup.example.test";
delete process.env.UNIFIED_BUYER_PORTAL;

const { adminRoute } = await import("../admin-web");
const { db, addBuyer, findBuyer, markInvited, setupLink } = await import("../lib");
const { getSetup, updateSetup, putSecret, getSecret } = await import("../store");
const { inviteExpired } = await import("../invite-renewal");
const { sageBuyerPortalEnabled } = await import("../buyer-portal-eligibility");
const { getWebsiteSettings } = await import("../website-settings");
const { ticketTables } = await import("../tickets");
afterAll(() => { db().close(); rmSync(dir, { recursive: true, force: true }); });

async function route(path: string, cookie = "", form?: Record<string, string>) {
  const url = new URL(path, process.env.SITE_URL);
  const req = new Request(url.href, { method: form ? "POST" : "GET", headers: { cookie } });
  return adminRoute(req, url, {
    ip: "fixture-ip", sameOrigin: () => true, readForm: async () => form ?? {},
    html: (body, status = 200) => new Response(body, { status }),
    redirect: (to, extra) => new Response(null, { status: 303, headers: { Location: to, ...extra } }),
  });
}
async function signIn() {
  const r = await route("/admin/login", "", { email: operator, password: shared });
  expect(r.status).toBe(303);
  const cookie = r.headers.get("Set-Cookie")!.split(";")[0];
  const html = await (await route("/admin", cookie)).text();
  return { cookie, t: html.match(/name="t" value="([^"]+)"/)![1] };
}
const count = () => (db().query("SELECT COUNT(*) AS n FROM buyers").get() as { n: number }).n;
const codeOf = (id: number) => (db().query("SELECT code FROM buyers WHERE id=?").get(id) as { code: string }).code;
const tables = () => (db().query("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(r => r.name).join(" ");
const metric = (html: string, label: string) => Number(html.match(new RegExp(`<span>${label}</span><strong>(\\d+)</strong>`))?.[1] ?? NaN);

if (mode === "off") {
  test("flag off: no cards, attach field, renewal, industry or new tables", async () => {
    const s = await signIn();
    const b = addBuyer("Example Off", "off@example.test");
    const code = b.code;
    const list = await (await route("/admin", s.cookie)).text();
    const page = await (await route(`/admin/b/${b.id}?tab=settings`, s.cookie)).text();
    for (const text of ['class="metrics"', "attachSetup", "Existing private setup"]) expect(list).not.toContain(text);
    for (const text of ["renew-link", "Make a new link", "Target industry"]) expect(page).not.toContain(text);
    for (const path of ["renew-link", "industry"]) {
      const r = await route(`/admin/b/${b.id}/${path}`, s.cookie, { t: s.t, confirmRenew: "1", industry: "Dental practices", industryRevision: "0" });
      expect(r.status).toBe(303);
    }
    expect(codeOf(b.id)).toBe(code);
    expect(findBuyer(code)?.id).toBe(b.id);
    expect(tables()).not.toMatch(/agency_invite_expiry|agency_website_settings|agency_launch|agency_create_requests/);
  });
} else {
  test("cards count real agencies only, from stored data", async () => {
    const s = await signIn();
    const fresh = addBuyer("Waiting Example", "waiting@example.test"); markInvited(fresh.id);
    const mid = addBuyer("Midway Example", "midway@example.test"); markInvited(mid.id);
    updateSetup(mid.id, x => { x.step = "brand"; x.brand = { productName: "Midway", ownerName: "M", ownerEmail: "midway@example.test" } as any; });
    const gone = addBuyer("Turned Off Example", "gone@example.test"); markInvited(gone.id);
    db().query("UPDATE buyers SET revoked_at = ? WHERE id = ?").run(new Date().toISOString(), gone.id);
    const demo = addBuyer("Team test 1", "demo@example.test", true); markInvited(demo.id);
    ticketTables();
    const ticket = (buyer: number, app: string, status: string) => db().query(
      "INSERT INTO tickets (buyer_id, app_id, subject, status, created_at, updated_at) VALUES (?, ?, 'Question', ?, 'x', 'x')").run(buyer, app, status);
    ticket(fresh.id, "a", "open"); ticket(demo.id, "b", "open"); ticket(mid.id, "c", "closed");
    const html = await (await route("/admin", s.cookie)).text();
    expect(html).toContain('class="metrics"');
    expect(metric(html, "Buyer workspaces")).toBe(2);
    expect(metric(html, "Invitations pending")).toBe(1);
    expect(metric(html, "Verified launches")).toBe(0);
    expect(metric(html, "Open support")).toBe(1);
    for (const w of ["Chloe", "Sage", "Telnyx"]) expect(html.match(/<div class="metrics">.*?<\/div><\/div>\s*<\/?/s)?.[0] ?? "").not.toContain(w);
  });

  test("renewal: confirmed, only that buyer, keeps data and keys, 14 days, old link dies", async () => {
    const s = await signIn();
    const a = addBuyer("Renew Example", "renew@example.test");
    const other = addBuyer("Untouched Example", "untouched@example.test");
    updateSetup(a.id, x => { x.step = "domain"; x.prefill = { ownerName: "R", ownerEmail: "renew@example.test", agencyName: "Renew Example" }; });
    putSecret(a.id, "cf_token", "fixture-secret-value-1234");
    const before = codeOf(a.id), otherCode = codeOf(other.id), setupBefore = JSON.stringify(getSetup(a.id));
    expect(inviteExpired(a)).toBe(false);
    const page = await (await route(`/admin/b/${a.id}?tab=settings`, s.cookie)).text();
    expect(page).toContain("Make a new link"); expect(page).toContain("This link does not run out.");
    expect(page).toMatch(/<input type="checkbox" name="confirmRenew" value="1" required>/);
    // Not confirmed: nothing changes.
    expect((await route(`/admin/b/${a.id}/renew-link`, s.cookie, { t: s.t })).status).toBe(400);
    expect(codeOf(a.id)).toBe(before);
    // Wrong CSRF: nothing changes.
    expect((await route(`/admin/b/${a.id}/renew-link`, s.cookie, { t: "bad", confirmRenew: "1" })).status).toBe(403);
    expect(codeOf(a.id)).toBe(before);
    const inviteRevision = page.match(/name="inviteRevision" value="([a-f0-9]{64})"/)![1];
    const renewalForm = { t: s.t, confirmRenew: "1", inviteRevision };
    const ok = await route(`/admin/b/${a.id}/renew-link`, s.cookie, renewalForm);
    expect(ok.status).toBe(200);
    const after = codeOf(a.id);
    expect(after).not.toBe(before);
    expect((await route(`/admin/b/${a.id}/renew-link`, s.cookie, renewalForm)).status).toBe(409);
    expect(codeOf(a.id)).toBe(after);
    expect(await ok.text()).toContain(setupLink(after));
    expect(findBuyer(before)).toBeNull();
    expect(findBuyer(after)?.id).toBe(a.id);
    expect(codeOf(other.id)).toBe(otherCode);
    expect(JSON.stringify(getSetup(a.id))).toBe(setupBefore);
    expect(getSecret(a.id, "cf_token")).toBe("fixture-secret-value-1234");
    const row = db().query("SELECT expires_at FROM agency_invite_expiry WHERE buyer_id=?").get(a.id) as { expires_at: string };
    const days = (Date.parse(row.expires_at) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13.99); expect(days).toBeLessThanOrEqual(14);
    expect(db().query("SELECT 1 FROM agency_invite_expiry WHERE buyer_id=?").get(other.id)).toBeNull();
    expect(inviteExpired(a)).toBe(false);
    expect(inviteExpired(other)).toBe(false);
    db().query("UPDATE agency_invite_expiry SET expires_at=? WHERE buyer_id=?").run(new Date(Date.now() - 1000).toISOString(), a.id);
    expect(inviteExpired(a)).toBe(true);
    const planningFlag = process.env.UNIFIED_LAUNCH_PLANNING;
    try {
      process.env.UNIFIED_LAUNCH_PLANNING = "0";
      expect(inviteExpired(a)).toBe(true);
    } finally {
      process.env.UNIFIED_LAUNCH_PLANNING = planningFlag;
    }
    // An expired link is renewable again; a finished agency is not affected by expiry or offered a new link.
    updateSetup(a.id, x => { x.phase = "done"; });
    expect(inviteExpired(a)).toBe(false);
    expect((await route(`/admin/b/${a.id}/renew-link`, s.cookie, { t: s.t, confirmRenew: "1" })).status).toBe(409);
    expect(codeOf(a.id)).toBe(after);
    const log = db().query("SELECT action, ok FROM admin_action_results WHERE buyer_id=? ORDER BY id").all(a.id) as { action: string; ok: number }[];
    expect(log.filter(l => l.action === "Renew invitation").map(l => l.ok)).toEqual([0, 1, 0, 0]);
  });

  test("renewal refuses a revoked agency and a test run", async () => {
    const s = await signIn();
    const off = addBuyer("Off Example", "off2@example.test");
    db().query("UPDATE buyers SET revoked_at = ? WHERE id = ?").run(new Date().toISOString(), off.id);
    const demo = addBuyer("Team test 2", "demo2@example.test", true);
    for (const b of [off, demo]) {
      const code = codeOf(b.id);
      await route(`/admin/b/${b.id}/renew-link`, s.cookie, { t: s.t, confirmRenew: "1" });
      expect(codeOf(b.id)).toBe(code);
    }
  });

  test("attach: exact code, link or stable ID only; no duplicate agency; ambiguous refused", async () => {
    const s = await signIn();
    const existing = addBuyer("Existing Example", "existing@example.test");
    updateSetup(existing.id, x => { x.step = "domain"; x.prefill = { ownerName: "Kept", ownerEmail: "existing@example.test", agencyName: "Existing Example" }; });
    const form = (attachSetup: string, extra: Record<string, string> = {}) => ({ t: s.t, owner: "New Owner", email: "different@example.test",
      name: "Different Name", launchBrand: "Attached Brand", launchDomain: "attached.example.test", launchWebsiteState: "pending", attachSetup, ...extra });
    const total = count();
    // Name, email and a near-miss code never match.
    for (const bad of ["Existing Example", "existing@example.test", codeOf(existing.id).slice(0, 21) + "x", "not-a-code", "00000000-0000-4000-8000-000000000000"]) {
      expect((await route("/admin/buyers", s.cookie, form(bad))).status).toBe(400);
      expect(count()).toBe(total);
    }
    const requestId = "a".repeat(32);
    const ok = await route("/admin/buyers", s.cookie, form(setupLink(existing.code), { requestId }));
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain("attached");
    expect(count()).toBe(total);
    expect(codeOf(existing.id)).toBe(existing.code);
    expect(getSetup(existing.id).prefill?.ownerName).toBe("Kept");
    expect(db().query("SELECT brand FROM agency_launch_brand WHERE buyer_id=?").get(existing.id)).toEqual({ brand: "Attached Brand" });
    // Same request again returns the same agency; a second attach to the same setup is refused.
    expect((await route("/admin/buyers", s.cookie, form(existing.code, { requestId }))).status).toBe(200);
    expect(count()).toBe(total);
    expect((await route("/admin/buyers", s.cookie, form(existing.code, { requestId: "b".repeat(32) }))).status).toBe(409);
    expect(count()).toBe(total);
    // Stable ID: one exact mapping attaches; case variants mapped to two setups are ambiguous.
    const one = addBuyer("Mapped One", "one@example.test"), two = addBuyer("Mapped Two", "two@example.test"), three = addBuyer("Mapped Three", "three@example.test");
    const id = "aaaaaaaa-1111-4444-8888-aaaaaaaaaaaa";
    db().exec("CREATE TABLE IF NOT EXISTS twin_portal_setups (portal_buyer_id TEXT PRIMARY KEY, buyer_id INTEGER NOT NULL UNIQUE REFERENCES buyers(id), created_at TEXT NOT NULL)");
    db().query("INSERT INTO twin_portal_setups VALUES (?, ?, 'fixture'), (?, ?, 'fixture')").run(id, one.id, id.toUpperCase(), two.id);
    const n = count();
    expect((await route("/admin/buyers", s.cookie, form(id))).status).toBe(409);
    expect(count()).toBe(n);
    db().query("INSERT INTO twin_portal_setups VALUES (?, ?, 'fixture')").run("bbbbbbbb-1111-4444-8888-bbbbbbbbbbbb", three.id);
    const mapped = await route("/admin/buyers", s.cookie, {
      t: s.t, intent: "attach", attachSetup: "bbbbbbbb-1111-4444-8888-bbbbbbbbbbbb", launchBrand: "Attached Brand"
    });
    expect(mapped.status).toBe(200);
    expect(count()).toBe(n);
    expect(db().query("SELECT brand FROM agency_launch_brand WHERE buyer_id=?").get(three.id)).toEqual({ brand: "Attached Brand" });
  });

  test("target industry: shared list and revision check; other settings kept; buyer sign-in stays off", async () => {
    const s = await signIn();
    expect(sageBuyerPortalEnabled()).toBe(false);
    const b = addBuyer("Industry Example", "industry@example.test");
    const page = await (await route(`/admin/b/${b.id}`, s.cookie)).text();
    expect(page).toContain("Target industry"); expect(page).toContain('name="industryRevision" value="0"');
    const post = (form: Record<string, string>) => route(`/admin/b/${b.id}/industry`, s.cookie, { t: s.t, ...form });
    expect((await post({ industry: "Not a listed industry", industryRevision: "0" })).status).toBe(400);
    expect((await post({ industry: "Dental practices", industryRevision: "abc" })).status).toBe(400);
    expect((await post({ industry: "Dental practices", industryRevision: "0" })).status).toBe(303);
    expect(getWebsiteSettings(b.id)).toMatchObject({ industry: "Dental practices", revision: 1, preset: "ava" });
    expect((await post({ industry: "Veterinary clinics", industryRevision: "0" })).status).toBe(409);
    expect(getWebsiteSettings(b.id).industry).toBe("Dental practices");
    db().query("UPDATE agency_website_settings SET public_email='hello@example.test', preset='ava' WHERE buyer_id=?").run(b.id);
    expect((await post({ industry: "Veterinary clinics", industryRevision: "1" })).status).toBe(303);
    expect(getWebsiteSettings(b.id)).toMatchObject({ industry: "Veterinary clinics", revision: 2, email: "hello@example.test" });
    expect(await (await route(`/admin/b/${b.id}`, s.cookie)).text()).toContain('name="industryRevision" value="2"');
    const off = addBuyer("Turned Off Industry", "off3@example.test");
    db().query("UPDATE buyers SET revoked_at = ? WHERE id = ?").run(new Date().toISOString(), off.id);
    await route(`/admin/b/${off.id}/industry`, s.cookie, { t: s.t, industry: "Dental practices", industryRevision: "0" });
    expect(db().query("SELECT 1 FROM agency_website_settings WHERE buyer_id=?").get(off.id)).toBeNull();
  });

  test("attach keeps existing imported details when the form leaves them blank, and refuses a brand needing review", async () => {
    const s = await signIn();
    db().exec(`CREATE TABLE IF NOT EXISTS twin_portal_setups (portal_buyer_id TEXT PRIMARY KEY, buyer_id INTEGER NOT NULL UNIQUE REFERENCES buyers(id), created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS twin_launch_buyers (id TEXT PRIMARY KEY, brand TEXT, domain TEXT, website TEXT, status TEXT, invitation TEXT)`);
    const b = addBuyer("Imported Example", "imported@example.test"), long = addBuyer("Long Brand Example", "long@example.test");
    db().query("INSERT INTO twin_launch_buyers VALUES (?, ?, ?, ?, 'Active', 'Accepted'), (?, ?, 'x.example.test', '', '', '')")
      .run("cccccccc-1111-4444-8888-cccccccccccc", "Imported Brand", "imported.example.test", "https://imported.example.test/", "dddddddd-1111-4444-8888-dddddddddddd", "B".repeat(70));
    db().query("INSERT INTO twin_portal_setups VALUES ('cccccccc-1111-4444-8888-cccccccccccc', ?, 'f'), ('dddddddd-1111-4444-8888-dddddddddddd', ?, 'f')").run(b.id, long.id);
    const base = { t: s.t, owner: "O", email: "o@example.test", name: "N", launchBrand: "", launchDomain: "", launchWebsite: "", launchWebsiteState: "pending" };
    expect((await route("/admin/buyers", s.cookie, { ...base, attachSetup: "dddddddd-1111-4444-8888-dddddddddddd" })).status).toBe(409);
    expect(db().query("SELECT 1 FROM agency_launch_brand WHERE buyer_id=?").get(long.id)).toBeNull();
    const ok = await route("/admin/buyers", s.cookie, { ...base, attachSetup: "cccccccc-1111-4444-8888-cccccccccccc" });
    expect(ok.status).toBe(200);
    const html = await ok.text();
    expect(html).toContain("imported@example.test"); expect(html).not.toMatch(/o@example\.test/);
    const page = await (await route(`/admin/b/${b.id}`, s.cookie)).text();
    expect(page).toContain("Imported Brand"); expect(page).toContain("imported.example.test");
    expect(db().query("SELECT website FROM agency_launch_plan WHERE buyer_id=?").get(b.id)).toEqual({ website: "https://imported.example.test/" });
  });

  test("agency pages keep tenant branding separate from operator provider setup", async () => {
    const s = await signIn();
    const b = addBuyer("Wording Example", "wording@example.test");
    for (const p of ["/admin", `/admin/b/${b.id}`, `/admin/b/${b.id}?tab=settings`, `/admin/b/${b.id}?tab=setup`, "/admin/settings"]) {
      const text = (await (await route(p, s.cookie)).text()).replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<[^>]+>/g, " ");
      expect(text).not.toMatch(/\b(Chloe|Sage|Twin)\b/i);
      if (p.endsWith("?tab=setup")) expect(text).toContain("Telnyx API key");
      else expect(text).not.toMatch(/\bTelnyx\b/i);
    }
  });
}
