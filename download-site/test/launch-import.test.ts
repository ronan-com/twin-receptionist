import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { importLaunchLinks } from "../launch-import";

const originalFlag = process.env.UNIFIED_LAUNCH_PLANNING;
beforeEach(() => { process.env.UNIFIED_LAUNCH_PLANNING = "1"; });
afterEach(() => {
  if (originalFlag === undefined) delete process.env.UNIFIED_LAUNCH_PLANNING;
  else process.env.UNIFIED_LAUNCH_PLANNING = originalFlag;
});

const one = "aaaaaaaa-1111-4444-8888-aaaaaaaaaaaa";
const two = "bbbbbbbb-1111-4444-8888-bbbbbbbbbbbb";
function fixture() {
  const d = new Database(":memory:");
  d.exec(`CREATE TABLE buyers (id INTEGER PRIMARY KEY, revoked_at TEXT, demo INTEGER, code TEXT, setting TEXT);
    CREATE TABLE sync_snapshots (buyer_id INTEGER, data TEXT);
    INSERT INTO buyers VALUES (1, NULL, 0, 'fake-code', 'keep'), (2, 'revoked', 0, 'other-code', 'keep');
    INSERT INTO sync_snapshots VALUES (1, 'unchanged');`);
  return d;
}
test("dry run writes nothing; reviewed links apply once without changing existing data", () => {
  process.env.UNIFIED_LAUNCH_PLANNING = "1";
  const d = fixture();
  const input = { buyers: [{ id: one }], reviewedLinks: [{ portalId: one, sageId: 1 }] };
  const before = d.query("SELECT * FROM buyers ORDER BY id").all();
  expect(importLaunchLinks(d, input).matched).toHaveLength(1);
  expect(d.query("SELECT name FROM sqlite_master WHERE name='twin_portal_setups'").get()).toBeNull();
  expect(importLaunchLinks(d, input, true).applied).toBe(1);
  expect(importLaunchLinks(d, input, true).applied).toBe(0);
  expect(d.query("SELECT * FROM buyers ORDER BY id").all()).toEqual(before);
  expect(d.query("SELECT * FROM sync_snapshots").all()).toEqual([{ buyer_id: 1, data: "unchanged" }]);
  d.close();
});
test("flag off, malformed input, conflicts and revoked records fail closed", () => {
  const d = fixture();
  delete process.env.UNIFIED_LAUNCH_PLANNING;
  expect(() => importLaunchLinks(d, { buyers: [] }, true)).toThrow();
  process.env.UNIFIED_LAUNCH_PLANNING = "1";
  expect(importLaunchLinks(d, { buyers: [{ id: "bad" }] }, true)).toMatchObject({
    invalid: [{ row: 1, reason: "Invalid Twin buyer ID" }], applied: 0, saved: 0,
  });
  const revoked = importLaunchLinks(d, { buyers: [{ id: one }], reviewedLinks: [{ portalId: one, sageId: 2 }] }, true);
  expect(revoked.ambiguous.length).toBeGreaterThan(0);
  expect(revoked.applied).toBe(0);
  const conflict = importLaunchLinks(d, { buyers: [{ id: one }, { id: two }], reviewedLinks: [{ portalId: one, sageId: 1 }, { portalId: two, sageId: 1 }] }, true);
  expect(conflict.ambiguous.length).toBeGreaterThan(0);
  expect(conflict.applied).toBe(0);
  expect(d.query("SELECT name FROM sqlite_master WHERE name='twin_portal_setups'").get()).toBeNull();
  d.close();
});
test("unlinked and non-reporting records stay visible", () => {
  process.env.UNIFIED_LAUNCH_PLANNING = "1";
  const d = fixture();
  d.exec("DELETE FROM sync_snapshots");
  const report = importLaunchLinks(d, { buyers: [{ id: one }] });
  expect(report.unmatchedTwin).toEqual([one]);
  expect(report.unmatchedSage).toEqual([1]);
  expect(report.offline).toEqual([1]);
  d.close();
});

test("existing revoked and demo links are isolated; neither a stale nor an absent identity can be re-pointed", () => {
  const d = fixture();
  const demo = "cccccccc-1111-4444-8888-cccccccccccc";
  const held = "dddddddd-1111-4444-8888-dddddddddddd";
  d.exec(`INSERT INTO buyers VALUES (3, NULL, 1, 'demo-code', 'keep'), (4, NULL, 0, 'unused', 'keep');
    CREATE TABLE twin_portal_setups(portal_buyer_id TEXT PRIMARY KEY, buyer_id INTEGER UNIQUE, created_at TEXT);
    INSERT INTO twin_portal_setups VALUES ('${one.toUpperCase()}', 2, 'original'), ('${demo}', 3, 'original')`);
  const input = { buyers: [{ id: one, brand: "Blocked" }, { id: two }, { id: demo }, { id: held }],
    reviewedLinks: [{ portalId: one, sageId: 4 }, { portalId: two.toUpperCase(), sageId: 1 }] };
  const r = importLaunchLinks(d, input, true);
  expect(r.ambiguous.map(i => i.portalId)).toContain(one);
  expect(r.ambiguous.map(i => i.portalId)).toContain(demo);
  expect(r.matched).toEqual([{ portalId: two, sageId: 1, source: "reviewed" }]);
  expect(r.unmatchedTwin).toEqual([held]);
  expect(r.applied).toBe(1);
  expect(d.query("SELECT id FROM twin_launch_buyers ORDER BY id").all()).toEqual([{ id: two }, { id: held }]);
  expect(d.query("SELECT * FROM twin_portal_setups WHERE buyer_id=2").get())
    .toEqual({ portal_buyer_id: one.toUpperCase(), buyer_id: 2, created_at: "original" });
  expect(d.query("SELECT * FROM twin_portal_setups WHERE buyer_id=4").get()).toBeNull();
  const omitted = importLaunchLinks(d, { buyers: [{ id: held }], reviewedLinks: [{ portalId: held, sageId: 1 }] }, true);
  expect(omitted.applied).toBe(0);
  expect(omitted.ambiguous.map(i => i.portalId)).toContain(two);
  d.close();
});

test("case variants cannot duplicate or replace an existing link, including historical collisions", () => {
  const d = fixture();
  d.exec(`INSERT INTO buyers VALUES (3, NULL, 0, 'three', 'keep');
    CREATE TABLE twin_portal_setups(portal_buyer_id TEXT PRIMARY KEY, buyer_id INTEGER UNIQUE, created_at TEXT);
    INSERT INTO twin_portal_setups VALUES ('${one.toUpperCase()}', 1, 'original')`);
  const before = d.query("SELECT * FROM twin_portal_setups").all();
  const repoint = { buyers: [{ id: one }], reviewedLinks: [{ portalId: one, sageId: 3 }] };
  expect(importLaunchLinks(d, repoint, true)).toMatchObject({ matched: [], applied: 0, saved: 0 });
  expect(importLaunchLinks(d, { buyers: [{ id: one }, { id: one.toUpperCase() }, { id: two }] }, true))
    .toMatchObject({ matched: [], unmatchedTwin: [two], applied: 0, saved: 1 });
  expect(d.query("SELECT * FROM twin_portal_setups").all()).toEqual(before);
  d.query("INSERT INTO twin_portal_setups VALUES (?, 3, 'legacy')").run(one);
  const collision = importLaunchLinks(d, { buyers: [{ id: one }] }, true);
  expect(collision.ambiguous.map(i => i.sageId).sort()).toEqual([1, 3]);
  expect(collision.saved).toBe(0);
  expect(d.query("SELECT id FROM twin_launch_buyers WHERE id=?").get(one)).toBeNull();
  d.close();
});

test("dry run and apply isolate invalid buyers, including a valid duplicate of an invalid row", () => {
  const d = fixture();
  d.exec("INSERT INTO buyers VALUES (3, NULL, 0, 'three', 'keep')");
  importLaunchLinks(d, { buyers: [{ id: two, brand: "Before" }] }, true);
  for (const bad of [{ website: "http://example.test" }, { website: "https://example.test/?key=fixture" },
    { brand: ["bad"] }, { brand: { name: "x".repeat(61) } }, { brand: "x".repeat(61) }, { brand: "x".repeat(60) + " " },
    { domain: "not a domain" }, { status: {} }, { invitationState: "https://example.test" }]) {
    const input = { buyers: [{ id: two, ...bad }, null,
      { id: one, brand: "x".repeat(60) }], reviewedLinks: [{ portalId: one, sageId: 1 }, { portalId: two, sageId: 3 }] };
    for (const apply of [false, true]) {
      const report = importLaunchLinks(d, input, apply);
      expect(report.invalid).toHaveLength(2);
      expect(report.invalid[0]).toMatchObject({ portalId: two, row: 1 });
      if (typeof bad.brand === "string") expect(report.invalid[0].reason).toContain("60");
      expect(report.invalid[1].row).toBe(2);
      expect(report.matched.map(l => l.portalId)).toEqual([one]);
      expect(report.unmatchedTwin).toEqual([]);
      expect(d.query("SELECT brand FROM twin_launch_buyers WHERE id=?").get(two)).toEqual({ brand: "Before" });
    }
    expect(d.query("SELECT portal_buyer_id FROM twin_portal_setups").all()).toEqual([{ portal_buyer_id: one }]);
    expect(d.query("SELECT brand FROM twin_launch_buyers WHERE id=?").get(one)).toEqual({ brand: "x".repeat(60) });
  }
  const duplicate = importLaunchLinks(d, { buyers: [{ id: two, website: false }, { id: two.toUpperCase() }],
    reviewedLinks: [{ portalId: two, sageId: 3 }] }, true);
  expect(duplicate).toMatchObject({ matched: [], applied: 0, saved: 0 });
  expect(duplicate.ambiguous.map(i => i.reason)).toContain("duplicate buyer ID in Twin snapshot");
  d.close();
});

test("a bad link or late metadata failure rolls back mappings, metadata and schema together", () => {
  const d = fixture();
  const link = { portalId: one, sageId: 1 };
  expect(() => importLaunchLinks(d, { buyers: [{ id: one }], reviewedLinks: [{ ...link, sageId: "1" }] }, true)).toThrow();
  expect(d.query("SELECT name FROM sqlite_master WHERE name LIKE 'twin_%'").all()).toEqual([]);
  importLaunchLinks(d, { buyers: [{ id: two, brand: "Before" }] }, true);
  d.exec(`CREATE TEMP TRIGGER fail_source BEFORE INSERT ON twin_launch_buyers WHEN NEW.id = '${one}'
    BEGIN SELECT RAISE(ABORT, 'fixture rollback'); END`);
  expect(() => importLaunchLinks(d, { buyers: [{ id: two, brand: "After" }, { id: one }], reviewedLinks: [link] }, true)).toThrow();
  expect(d.query("SELECT id, brand FROM twin_launch_buyers").all()).toEqual([{ id: two, brand: "Before" }]);
  expect(d.query("SELECT name FROM sqlite_master WHERE name='twin_portal_setups'").get()).toBeNull();
  d.close();
});

test("the JSON file command defaults to a read-only dry run and requires the explicit apply switch", () => {
  const dir = mkdtempSync(join(tmpdir(), "launch-cli-"));
  try {
    const site = join(dir, "fixture.db"), inventory = join(dir, "buyers.json");
    const d = new Database(site, { create: true });
    d.exec("CREATE TABLE buyers(id INTEGER PRIMARY KEY, revoked_at TEXT, demo INTEGER)");
    d.close();
    writeFileSync(inventory, JSON.stringify({ buyers: [{ id: one, status: "pending" }] }));
    const run = (...args: string[]) => Bun.spawnSync(["bun", "launch-import.ts", site, inventory, ...args],
      { cwd: join(import.meta.dir, ".."), env: { ...process.env, UNIFIED_LAUNCH_PLANNING: "1" } });
    const before = readFileSync(site);
    expect(run("--write").exitCode).not.toBe(0);
    const dry = run();
    expect(dry.exitCode).toBe(0);
    expect(JSON.parse(dry.stdout.toString())).toMatchObject({ saved: 0, unmatchedTwin: [one] });
    expect(readFileSync(site)).toEqual(before);
    const apply = run("--apply");
    expect(apply.exitCode).toBe(0);
    expect(JSON.parse(apply.stdout.toString()).saved).toBe(1);
    expect(JSON.parse(run("--apply").stdout.toString()).saved).toBe(0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI dry run reconciles an existing site without mutating it or exposing source metadata", () => {
  const dir = mkdtempSync(join(tmpdir(), "launch-cli-reconcile-"));
  try {
    const site = join(dir, "fixture.db"), inventory = join(dir, "buyers.json");
    const missing = join(dir, "missing.db");
    const three = "cccccccc-1111-4444-8888-cccccccccccc";
    const four = "dddddddd-1111-4444-8888-dddddddddddd";
    const d = new Database(site, { create: true });
    d.exec(`CREATE TABLE buyers(id INTEGER PRIMARY KEY, revoked_at TEXT, demo INTEGER);
      INSERT INTO buyers VALUES (1, NULL, 0), (2, NULL, 0), (3, NULL, 0);
      CREATE TABLE sync_snapshots(buyer_id INTEGER, data TEXT);
      INSERT INTO sync_snapshots VALUES (1, 'fixture snapshot');
      CREATE TABLE twin_portal_setups(portal_buyer_id TEXT PRIMARY KEY, buyer_id INTEGER UNIQUE, created_at TEXT);
      INSERT INTO twin_portal_setups VALUES ('${one}', 1, 'original');
      CREATE TABLE twin_launch_buyers(id TEXT COLLATE NOCASE PRIMARY KEY, brand TEXT, domain TEXT, website TEXT, status TEXT, invitation TEXT);
      INSERT INTO twin_launch_buyers(id, brand) VALUES ('${one}', 'Original brand');`);
    d.close();
    writeFileSync(inventory, JSON.stringify({
      buyers: [{ id: one, brand: "Synthetic updated brand" },
        { id: two, website: "https://example.test/?private=fixture-only" },
        { id: three, status: "pending" }, { id: four }],
      reviewedLinks: [{ portalId: two, sageId: 2 }, { portalId: three, sageId: 3 }],
    }));
    const before = readFileSync(site);
    const source = readFileSync(inventory);
    const run = (path: string, flag = "1") => Bun.spawnSync(
      [process.execPath, "launch-import.ts", path, inventory],
      { cwd: join(import.meta.dir, ".."), env: { UNIFIED_LAUNCH_PLANNING: flag } },
    );
    const dry = run(site);
    expect(dry.exitCode).toBe(0);
    expect(JSON.parse(dry.stdout.toString())).toMatchObject({
      matched: [{ portalId: one, sageId: 1, source: "existing" },
        { portalId: three, sageId: 3, source: "reviewed" }],
      unmatchedTwin: [four], unmatchedSage: [], ambiguous: [], offline: [2, 3],
      invalid: [{ row: 2, portalId: two }], applied: 0, saved: 0,
    });
    expect(dry.stdout.toString()).not.toContain("Synthetic updated brand");
    expect(dry.stdout.toString()).not.toContain("fixture-only");
    expect(run(site, "0").exitCode).not.toBe(0);
    expect(run(missing).exitCode).not.toBe(0);
    expect(existsSync(missing)).toBe(false);
    expect(readFileSync(site)).toEqual(before);
    expect(readFileSync(inventory)).toEqual(source);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
