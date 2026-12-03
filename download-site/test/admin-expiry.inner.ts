// A renewed link past its date answers 410 on the real server; everything else, and the flag-off site, is untouched.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const flag = process.env.EXPIRY_FLAG === "1";
const dir = mkdtempSync(join(tmpdir(), "admin-expiry-"));
const PORT = 47000 + Math.floor(Math.random() * 900);
const SITE = `http://127.0.0.1:${PORT}`;
process.env.DATA_DIR = dir; process.env.SETUP_SECRET_KEY = Buffer.alloc(32, 7).toString("base64"); process.env.SITE_URL = SITE;
process.env.UNIFIED_LAUNCH_PLANNING = flag ? "1" : "0";
const { addBuyer, db } = await import("../lib");
const { updateSetup } = await import("../store");
const { renewInvitation } = await import("../invite-renewal");
let server: ReturnType<typeof Bun.spawn> | null = null;

beforeAll(async () => {
  server = Bun.spawn(["bun", "server.ts"], { cwd: join(import.meta.dir, ".."), stdout: "ignore", stderr: "ignore",
    env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", SITE_URL: SITE, DATA_DIR: dir, ADMIN_EMAILS: "boss@example.test", MOCK_RAILWAY: "1" } });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${SITE}/healthz`)).ok) return; } catch {} await Bun.sleep(100); }
  throw new Error("the site didn't start");
}, 30_000);
afterAll(() => { server?.kill(); rmSync(dir, { recursive: true, force: true }); });
const status = async (path: string) => (await fetch(SITE + path, { redirect: "manual" })).status;

test(`setup links, expiry and the admin stylesheet (flag ${flag ? "on" : "off"})`, async () => {
  const plain = addBuyer("Plain Example", "plain@example.test");
  const renewed = addBuyer("Renewed Example", "renewed@example.test");
  const old = renewed.code;
  expect(await status(`/setup/${plain.code}`)).toBe(200);
  if (flag) {
    const r = renewInvitation(renewed.id, { confirmRenew: "1" }, "boss@example.test", c => c);
    if (!r.ok) throw new Error(r.message);
    expect(await status(`/setup/${old}`)).toBe(404);
    expect(await status(`/setup/${r.link}`)).toBe(200);
  }
  const code = flag ? (db().query("SELECT code FROM buyers WHERE id=?").get(renewed.id) as { code: string }).code : old;
  expect(await status(`/setup/${code}`)).toBe(200);
  // Past its date: 410 on the page, the live status, a form post and the Open door; the buyer's row and setup are not touched.
  if (flag) db().query("UPDATE agency_invite_expiry SET expires_at=? WHERE buyer_id=?").run(new Date(Date.now() - 1000).toISOString(), renewed.id);
  const want = flag ? 410 : 200;
  expect(await status(`/setup/${code}`)).toBe(want);
  // The polling endpoint deliberately gives the same "gone" response for inaccessible setups.
  expect(await status(`/setup/${code}/status`)).toBe(flag ? 404 : 200);
  expect(await status(`/setup/${code}/oauth/openrouter`)).not.toBe(200);
  const post = await fetch(`${SITE}/setup/${code}/a/start`, { method: "POST", redirect: "manual", headers: { origin: SITE, "content-type": "application/x-www-form-urlencoded" }, body: "t=x" });
  expect(post.status).toBe(flag ? 410 : 403);
  if (flag) {
    const body = await (await fetch(`${SITE}/setup/${code}`)).text();
    expect(body).toContain("This link has expired");
    expect(body).not.toMatch(/Chloe|Sage|Twin|Telnyx/);
    // A finished agency keeps its link.
    updateSetup(renewed.id, x => { x.phase = "done"; });
    expect(await status(`/setup/${code}`)).toBe(200);
  }
  expect(await status(`/setup/${plain.code}`)).toBe(200);
  // The admin stylesheet is served on the site and carries the console look.
  const css = await fetch(`${SITE}/admin.css`);
  expect(css.status).toBe(200);
  expect(await css.text()).toContain("body.adm.console");
});
