import { Database } from "bun:sqlite";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:net";
import { strict as assert } from "node:assert";

const baseline = process.env.ROLLBACK_BASELINE;
if (!baseline) throw new Error("Set ROLLBACK_BASELINE to a staging copy of the last working installer.");
const candidate = resolve(import.meta.dir, "..");
const dir = mkdtempSync(join(tmpdir(), "sage-rollback-fixture-"));
const port = await new Promise<number>(resolvePort => {
  const srv = createServer();
  srv.listen(0, "127.0.0.1", () => {
    const address = srv.address();
    if (!address || typeof address === "string") throw new Error("no fixture port");
    srv.close(() => resolvePort(address.port));
  });
});
const site = `http://127.0.0.1:${port}`;
const shared = "fixture shared password";
Object.assign(process.env, {
  SITE_URL: site, DATA_DIR: dir, ADMIN_EMAILS: "rollback@example.test",
  ADMIN_PASSWORD_HASH: await Bun.password.hash(shared), UNIFIED_LAUNCH_PLANNING: "1",
  SETUP_SECRET_KEY: Buffer.alloc(32, 7).toString("base64"), HOST: "127.0.0.1", PORT: String(port),
});
const { addBuyer, db } = await import("../lib");
const { newAdminLink } = await import("../admin-web");
const { newSyncToken } = await import("../sync");
const { updateSetup } = await import("../store");
const { importLaunchLinks } = await import("../launch-import");
const buyer = addBuyer("Rollback Fixture", "owner@example.test");
updateSetup(buyer.id, (s) => { s.phase = "done"; s.step = "done"; s.resultUrl = "https://fixture.example.test"; });
newSyncToken(buyer.id);
const d = db();
const rows = d.query("select id, code, hex(token_hash) as sync from buyers join sync_tokens on buyer_id = id where id = ?");
const expected = rows.get(buyer.id);
assert(expected);
const backupPath = join(dir, "backup.db");
d.query("VACUUM INTO ?").run(backupPath);
const backup = new Database(backupPath, { readonly: true });
assert.deepEqual(backup.query("pragma integrity_check").get(), { integrity_check: "ok" });
assert.deepEqual(backup.query("select id, code, hex(token_hash) as sync from buyers join sync_tokens on buyer_id = id where id = ?").get(buyer.id), expected);
backup.close();

let active: ReturnType<typeof Bun.spawn> | undefined;
async function stop() { if (active) { active.kill(); await active.exited; active = undefined; } }
async function start(path: string, enabled: boolean, dataDir = dir) {
  active = Bun.spawn([process.execPath, "server.ts"], {
    cwd: path, env: { ...process.env, DATA_DIR: dataDir, UNIFIED_LAUNCH_PLANNING: enabled ? "1" : "0" },
    stdout: "ignore", stderr: "inherit",
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(site + "/healthz")).ok) return; } catch {}
    await Bun.sleep(60);
  }
  throw new Error("fixture process failed health");
}
const agency = `/admin/b/${buyer.id}`;
let cookie = "";
const get = (path: string) => fetch(site + path, { headers: { cookie }, redirect: "manual" });
const post = (path: string, fields: Record<string, string> = {}) => fetch(site + path, {
  method: "POST", redirect: "manual", headers: { cookie, origin: site, "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(fields),
});
const cookieOf = (r: Response) => {
  assert.equal(r.status, 303);
  const value = r.headers.get("set-cookie")?.split(";")[0];
  assert(value);
  return value;
};
async function pages() {
  const result = [];
  for (const path of ["/admin", agency, agency + "?tab=setup", "/admin/settings"]) {
    const response = await get(path);
    assert.equal(response.status, 200);
    result.push((await response.text()).replace(/data-since="[^"]+"/g, 'data-since=""').replace(/>\s+</g, "><"));
  }
  return result;
}
try {
  await start(resolve(baseline), false);
  cookie = cookieOf(await post(new URL(newAdminLink("rollback@example.test")).pathname));
  assert((await (await get(agency)).text()).includes("Rollback Fixture"));
  const baselinePages = await pages();
  await stop();

  // Compare against 77bcf55 when rehearsing round 3. Other historical
  // installer builds can have legitimately different pages.
  if (process.env.COMPARE_FLAG_OFF === "1") {
    await start(candidate, false);
    assert.deepEqual(await pages(), baselinePages);
    await stop();
  }
  await start(candidate, true);
  cookie = cookieOf(await post(new URL(newAdminLink("rollback@example.test")).pathname));
  const page = await (await get(agency)).text();
  assert(page.includes("Launch plan"));
  const csrf = page.match(/name="t" value="([^"]+)"/)?.[1];
  assert(csrf);
  const written = await post(agency + "/launch-plan", { t: csrf, launchDomain: "fixture.example.test", launchWebsiteState: "building" });
  assert.equal(written.status, 303);
  assert.deepEqual(rows.get(buyer.id), expected);
  assert.equal((await post("/admin/password", { t: csrf, password: "fixture individual password" })).status, 200);
  const receipt = "a".repeat(32);
  assert.equal((await post("/admin/buyers", { t: csrf, name: "Disposable fixture", email: "delete@example.test", requestId: receipt })).status, 200);
  const disposable = d.query("SELECT buyer_id FROM agency_create_requests WHERE request_id=?").get(receipt) as { buyer_id: number };
  const twin = "aaaaaaaa-1111-4444-8888-aaaaaaaaaaaa";
  assert.equal(importLaunchLinks(d, { buyers: [{ id: twin, brand: "Rollback brand" }], reviewedLinks: [{ portalId: twin, sageId: buyer.id }] }, true).saved, 1);
  await stop();

  // Roll back the executable, not the live data. The snapshot above is tested separately.
  await start(resolve(baseline), false);
  const old = await (await get(agency)).text();
  assert(old.includes("Rollback Fixture") && old.includes("https://fixture.example.test") && !old.includes("Launch plan"));
  assert.deepEqual(rows.get(buyer.id), expected);
  assert.deepEqual(d.query("select domain from agency_launch_plan where buyer_id = ?").get(buyer.id), { domain: "fixture.example.test" });
  assert.equal((await post(`/admin/b/${disposable.buyer_id}/delete`, { t: csrf })).headers.get("location"), "/admin?m=deleted");
  assert.deepEqual(d.query("SELECT buyer_id FROM agency_create_requests WHERE request_id=?").get(receipt), { buyer_id: null });
  for (const table of ["agency_launch_plan", "agency_launch_brand", "agency_launch_overrides"]) {
    assert.equal(d.query(`SELECT 1 FROM ${table} WHERE buyer_id=?`).get(disposable.buyer_id), null);
  }
  assert.equal((await post("/admin/logout", { t: csrf })).status, 303);
  assert.equal(d.query("SELECT 1 FROM admin_operator_sessions LIMIT 1").get(), null);
  cookie = cookieOf(await post("/admin/login", { email: "rollback@example.test", password: shared }));
  assert.equal((await get("/admin/alerts/live")).status, 200);
  await stop();

  await start(candidate, true);
  assert.equal((await get("/admin/alerts/live")).status, 401);
  cookie = cookieOf(await post("/admin/login", { email: "rollback@example.test", password: "fixture individual password" }));
  const restored = await (await get(agency)).text();
  assert(restored.includes("Rollback brand") && restored.includes("fixture.example.test") && restored.includes("Operator activity"));
  assert.deepEqual(rows.get(buyer.id), expected);
  assert.deepEqual(d.query("PRAGMA foreign_key_check").all(), []);
  console.log("Synthetic rollback and re-enable preserved launch data, setup and sync identities, and enforced session provenance.");
  await stop();
  // Restore only the fixture snapshot into a different temporary directory.
  // This deliberately never replaces the active working database.
  const restoredDir = mkdtempSync(join(tmpdir(), "sage-restored-fixture-"));
  try {
    copyFileSync(backupPath, join(restoredDir, "site.db"));
    await start(candidate, true, restoredDir);
    cookie = cookieOf(await post("/admin/login", { email: "rollback@example.test", password: shared }));
    const restoredPage = await (await get(agency)).text();
    assert(restoredPage.includes("Rollback Fixture") && restoredPage.includes("https://fixture.example.test"));
    const restoredDb = new Database(join(restoredDir, "site.db"), { readonly: true });
    try {
      assert.deepEqual(restoredDb.query("pragma integrity_check").get(), { integrity_check: "ok" });
      assert.deepEqual(restoredDb.query("select id, code, hex(token_hash) as sync from buyers join sync_tokens on buyer_id = id where id = ?").get(buyer.id), expected);
    } finally { restoredDb.close(); }
    console.log("A separate restored synthetic backup started successfully with preserved agency and sync identity.");
  } finally { await stop(); rmSync(restoredDir, { recursive: true, force: true }); }
} finally { await stop(); d.close(); rmSync(dir, { recursive: true, force: true }); }
