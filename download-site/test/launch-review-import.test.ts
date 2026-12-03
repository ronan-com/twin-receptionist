import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { launchReview, launchChecks, editLaunchReview } from "../launch-review";
import { importLaunchReviews } from "../launch-review-import";

const id = "a515b420-fdbc-422d-8c42-464536f8bbed";
const second = "b515b420-fdbc-422d-8c42-464536f8bbed";
function fixture() {
  const d = new Database(":memory:", { strict: true });
  d.exec(`
    CREATE TABLE buyers(id INTEGER PRIMARY KEY, code TEXT, code_hash BLOB, name TEXT, email TEXT, demo INTEGER, revoked_at TEXT);
    CREATE TABLE setups(buyer_id INTEGER PRIMARY KEY, data TEXT);
    CREATE TABLE agency_launch_plan(buyer_id INTEGER PRIMARY KEY, domain TEXT, website TEXT, website_state TEXT);
    CREATE TABLE agency_launch_brand(buyer_id INTEGER PRIMARY KEY, brand TEXT);
    CREATE TABLE twin_portal_setups(portal_buyer_id TEXT PRIMARY KEY, buyer_id INTEGER);
    INSERT INTO agency_launch_brand VALUES(1,'Fixture Voice'),(2,'Second Fixture');
    INSERT INTO agency_launch_plan VALUES(1,'agency.example.test','https://agency.example.test/','published'),
      (2,'second.example.test','https://second.example.test/','published');
    INSERT INTO setups VALUES(1,'{"phase":"done","resultUrl":"https://app.agency.example.test"}'),
      (2,'{"phase":"idle"}');
  `);
  d.query("INSERT INTO buyers VALUES(?,?,?,?,?,0,NULL)").run(1, "A".repeat(22), Buffer.alloc(32, 1), "private account one", "private-one@example.test");
  d.query("INSERT INTO buyers VALUES(?,?,?,?,?,0,NULL)").run(2, "B".repeat(22), Buffer.alloc(32, 2), "private account two", "private-two@example.test");
  d.query("INSERT INTO twin_portal_setups VALUES(?,1),(?,2)").run(id, second);
  return d;
}
const base = {
  portalId: id, sageId: 1, sageCodeHash: "01".repeat(32), sourceRevision: 5, evidenceReviewed: true,
  contactEmail: "public@example.test", checks: launchChecks.map(c => c.id), verified: true,
  brandName: "Fixture Voice", websiteUrl: "https://agency.example.test/", dashboardUrl: "https://app.agency.example.test",
};
const pending = {
  portalId: second, sageId: 2, sageCodeHash: "02".repeat(32), sourceRevision: 5, evidenceReviewed: true,
  contactEmail: "pending@example.test", checks: [], verified: false,
  brandName: "Second Fixture", websiteUrl: "https://second.example.test/", dashboardUrl: "",
};
const pin = (d: Database, row: typeof base | typeof pending) => ({ ...row, expectedRevision: launchReview(row.sageId, d).revision });

test("dry run is read-only; apply preserves actual verified evidence and exact retry is a no-op", () => {
  const d = fixture();
  try {
    const schema = () => d.query("SELECT name FROM sqlite_master").all();
    const original = schema();
    const dry = importLaunchReviews(d, { reviews: [base, pending] });
    expect(dry.toImport).toBe(2);
    expect(dry.applied).toBe(0);
    expect(dry.planned[0].expectedRevision).toBe(launchReview(1, d).revision);
    expect(JSON.stringify(dry)).not.toContain("@example");
    expect(schema()).toEqual(original);
    expect(() => importLaunchReviews(d, { reviews: [base, pending] }, true)).toThrow("Pin");
    expect(schema()).toEqual(original);
    const source = { reviews: [pin(d, base), pin(d, pending)] };
    expect(importLaunchReviews(d, source, true).applied).toBe(2);
    expect(launchReview(1, d)).toMatchObject({
      verified: true, contactEmail: base.contactEmail, checks: base.checks, blocked: "",
    });
    expect(launchReview(2, d)).toMatchObject({ verified: false, contactEmail: pending.contactEmail, checks: [] });
    const after = launchReview(1, d).revision;
    expect(importLaunchReviews(d, source, true).unchanged).toBe(2);
    expect(launchReview(1, d).revision).toBe(after);
    expect(() => importLaunchReviews(d, { reviews: [{ ...source.reviews[0], sourceRevision: 6 }] }, true)).toThrow("prior");
    // Runtime edits clear migrated attestations. The importer cannot restore stale proof.
    d.query("UPDATE setups SET data=? WHERE buyer_id=1").run('{"phase":"done","resultUrl":"https://changed.example.test"}');
    expect(launchReview(1, d).verified).toBe(false);
    expect(launchReview(1, d).checks).toEqual([]);
    expect(() => importLaunchReviews(d, source, true)).toThrow("prior");
  } finally { d.close(); }
});

test("invalid source proof, mismatches, prior local records, bad identity and stale revisions fail atomically", () => {
  const d = fixture();
  try {
    const wrong = { ...pin(d, base), dashboardUrl: "https://wrong.example.test" };
    expect(() => importLaunchReviews(d, { reviews: [pin(d, pending), wrong] }, true)).toThrow("evidence");
    expect(d.query("SELECT 1 FROM sqlite_master WHERE name='agency_launch_review'").get()).toBeNull();
    expect(() => importLaunchReviews(d, { reviews: [{ ...base, checks: ["hosting"] }] })).toThrow("seven");
    expect(() => importLaunchReviews(d, { reviews: [{ ...base, evidenceReviewed: false }] })).toThrow("explicit");
    expect(() => importLaunchReviews(d, { reviews: [{ ...base, checks: [...base.checks, "unapproved"] }] })).toThrow("checks");
    expect(() => importLaunchReviews(d, { reviews: [{ ...base, sageCodeHash: "00".repeat(32) }] })).toThrow("mapping");
    expect(() => importLaunchReviews(d, { reviews: [{ ...pin(d, base), expectedRevision: "0".repeat(64) }] }, true)).toThrow("revision");
    const missing = { ...pending, checks: ["hosting"], dashboardUrl: "https://app.second.example.test" };
    expect(() => importLaunchReviews(d, { reviews: [missing] })).toThrow("evidence");
    const local = editLaunchReview(1, { mode: "contact", reviewRevision: launchReview(1, d).revision,
      contactEmail: "locally-reviewed@example.test" }, "operator", d);
    expect(local.ok).toBe(true);
    expect(() => importLaunchReviews(d, { reviews: [base] })).toThrow("local launch review already exists");
    d.query("UPDATE buyers SET revoked_at='revoked' WHERE id=2").run();
    expect(() => importLaunchReviews(d, { reviews: [pending] })).toThrow("Inactive");
  } finally { d.close(); }
});
