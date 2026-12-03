import { Database } from "bun:sqlite";
import { mkdtempSync } from "node:fs";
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
Object.assign(process.env, {
  SITE_URL: site, DATA_DIR: dir, ADMIN_EMAILS: "rollback@example.test",
  SETUP_SECRET_KEY: Buffer.alloc(32, 7).toString("base64"), HOST: "127.0.0.1", PORT: String(port),
});
const { addBuyer, db } = await import("../lib");
const { newAdminLink } = await import("../admin-web");
const { newSyncToken } = await import("../sync");
const { updateSetup } = await import("../store");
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
async function start(path: string, enabled: boolean) {
  active = Bun.spawn([process.execPath, "server.ts"], {
    cwd: path, env: { ...process.env, UNIFIED_LAUNCH_PLANNING: enabled ? "1" : "0" },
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
try {
  await start(resolve(baseline), false);
  const login = await fetch(newAdminLink("rollback@example.test"), { method: "POST", redirect: "manual", headers: { origin: site, "content-type": "application/x-www-form-urlencoded" }, body: "" });
  cookie = (login.headers.get("set-cookie") || "").split(";")[0];
  assert(cookie);
  assert((await (await get(agency)).text()).includes("Rollback Fixture"));
  await stop();

  await start(candidate, true);
  const page = await (await get(agency)).text();
  assert(page.includes("Launch plan"));
  const csrf = page.match(/name="t" value="([^"]+)"/)?.[1];
  assert(csrf);
  const written = await fetch(site + agency + "/launch-plan", {
    method: "POST", redirect: "manual", headers: { cookie, origin: site, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ t: csrf, launchDomain: "fixture.example.test", launchWebsiteState: "building" }),
  });
  assert.equal(written.status, 303);
  assert.deepEqual(rows.get(buyer.id), expected);
  await stop();

  // Roll back the executable, not the live data. The snapshot above is tested separately.
  await start(resolve(baseline), false);
  const old = await (await get(agency)).text();
  assert(old.includes("Rollback Fixture") && old.includes("https://fixture.example.test") && !old.includes("Launch plan"));
  assert.deepEqual(rows.get(buyer.id), expected);
  assert.deepEqual(d.query("select domain from agency_launch_plan where buyer_id = ?").get(buyer.id), { domain: "fixture.example.test" });
  console.log("Fixture backup opened with integrity ok; launch saved; rollback kept the same admin session, setup code, sync identity and newer launch data.");
} finally { await stop(); d.close(); }
