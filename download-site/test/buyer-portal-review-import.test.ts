import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { importReviewedTwinAccess } from "../buyer-portal-review-import";
import { recordReviewedTwinAccess } from "../buyer-portal-eligibility";

const one = "aaaaaaaa-1111-4444-8888-aaaaaaaaaaaa";
const two = "bbbbbbbb-1111-4444-8888-bbbbbbbbbbbb";
const email = (id: number) => `fixture-${id}@example.test`;
const fingerprint = (id: number) => Buffer.alloc(32, id).toString("hex");
const base = (buyerId = 1, expectedRevision = 0) => ({
  buyerId, twinId: buyerId === 1 ? one.toUpperCase() : two, buyerFingerprint: fingerprint(buyerId), expectedRevision,
});
const accepted = (buyerId = 1, expectedRevision = 0, subject = `fixture-account-${buyerId}`) => ({
  ...base(buyerId, expectedRevision), state: "accepted" as const, subject, email: email(buyerId),
});
const withheld = (buyerId = 1, expectedRevision = 0) => ({ ...base(buyerId, expectedRevision), state: "withheld" as const });
const doc = (...decisions: (ReturnType<typeof accepted> | ReturnType<typeof withheld>)[]) => ({ decisions });
function fixture(d = new Database(":memory:")) {
  d.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE buyers(id INTEGER PRIMARY KEY, email TEXT, code_hash BLOB, revoked_at TEXT, demo INTEGER);
    CREATE TABLE twin_portal_setups(portal_buyer_id TEXT PRIMARY KEY,buyer_id INTEGER UNIQUE,created_at TEXT);
    CREATE TABLE buyer_portal_codes(id INTEGER PRIMARY KEY,buyer_id INTEGER);
    CREATE TABLE buyer_portal_sessions(id INTEGER PRIMARY KEY,buyer_id INTEGER);
    CREATE TABLE buyer_portal_handoffs(id INTEGER PRIMARY KEY,session_id INTEGER REFERENCES buyer_portal_sessions(id) ON DELETE CASCADE);
    INSERT INTO twin_portal_setups VALUES ('${one.toUpperCase()}',1,'fixture'),('${two}',2,'fixture');`);
  for (const id of [1,2]) d.query("INSERT INTO buyers VALUES(?,?,?,NULL,0)").run(id,email(id),Buffer.from(fingerprint(id),"hex"));
  return d;
}
const hasReview = (d: Database) => d.query("SELECT 1 FROM sqlite_master WHERE name='buyer_portal_twin_reviews'").get() !== null;
const review = (d: Database) => d.query("SELECT buyer_id,twin_id,subject,email,revision FROM buyer_portal_twin_reviews ORDER BY buyer_id").all();
function grant(d: Database) {
  d.exec("INSERT INTO buyer_portal_codes VALUES(1,1); INSERT INTO buyer_portal_sessions VALUES(1,1); INSERT INTO buyer_portal_handoffs VALUES(1,1);");
}
function grants(d: Database) {
  return ["buyer_portal_codes","buyer_portal_sessions","buyer_portal_handoffs"].map(t => d.query("SELECT * FROM " + t).all().length);
}

test("read-only planning is atomic, apply changes and invalidates only changed decisions; retry leaves new grants intact", () => {
  const d = fixture();
  try {
    const manifest = doc(accepted(), withheld(2));
    grant(d);
    expect(importReviewedTwinAccess(d,manifest)).toEqual({decisions:2,accepted:1,withheld:1,unchanged:0,applied:0});
    expect(hasReview(d)).toBe(false);
    expect(grants(d)).toEqual([1,1,1]);
    expect(importReviewedTwinAccess(d,manifest,true)).toMatchObject({applied:2});
    expect(review(d)).toEqual([
      {buyer_id:1,twin_id:one.toUpperCase(),subject:"fixture-account-1",email:email(1),revision:1},
      {buyer_id:2,twin_id:two,subject:null,email:null,revision:1},
    ]);
    expect(grants(d)).toEqual([0,0,0]);
    grant(d);
    expect(importReviewedTwinAccess(d,manifest,true)).toEqual({decisions:2,accepted:0,withheld:0,unchanged:2,applied:0});
    expect(grants(d)).toEqual([1,1,1]);
  } finally { d.close(); }
});

test("withdrawal is durable; stale acceptance after withdrawal or re-acceptance cannot advance or clear fresh sessions", () => {
  const d = fixture();
  try {
    const initial = doc(accepted());
    importReviewedTwinAccess(d,initial,true);
    grant(d);
    expect(importReviewedTwinAccess(d,doc(withheld(1,1)),true).applied).toBe(1);
    expect(grants(d)).toEqual([0,0,0]);
    expect(() => importReviewedTwinAccess(d,initial,true)).toThrow("Stale");
    expect(review(d)).toMatchObject([{subject:null,revision:2}]);
    expect(importReviewedTwinAccess(d,doc(accepted(1,2)),true).applied).toBe(1);
    grant(d);
    expect(() => importReviewedTwinAccess(d,initial,true)).toThrow("Stale");
    expect(() => importReviewedTwinAccess(d,doc(accepted(1,3,"replacement")),true)).toThrow("Withdraw");
    expect(grants(d)).toEqual([1,1,1]);
    expect(review(d)).toMatchObject([{subject:"fixture-account-1",revision:3}]);
    d.query("UPDATE buyer_portal_twin_reviews SET subject=NULL,email=NULL WHERE buyer_id=1").run();
    expect(review(d)).toMatchObject([{subject:null,revision:4}]);
    expect(() => importReviewedTwinAccess(d,doc(accepted(1,3)),true)).toThrow("Stale review revision");
  } finally { d.close(); }
});

test("invalid fingerprints, identities, duplicates, mailboxes, mapping collisions and late writes fail closed", () => {
  const d = fixture();
  try {
    const invalid = [
      doc(accepted(),{...withheld(2),buyerFingerprint:fingerprint(1)}),
      doc(accepted(),{...accepted(2),email:"other@example.test"}),
      doc(accepted(),accepted(2,0,"fixture-account-1")),
      doc(accepted(),withheld()),
      doc({ ...accepted(), twinId:one }),
      doc({ ...accepted(), email:"a@example.test,b@example.test" }),
    ];
    for (const manifest of invalid) {
      expect(() => importReviewedTwinAccess(d,manifest,true)).toThrow();
      expect(hasReview(d)).toBe(false);
    }
    d.exec("INSERT INTO buyers VALUES (3,'fixture-3@example.test',x'01',NULL,0)");
    d.query("INSERT INTO twin_portal_setups VALUES(?,3,'fixture')").run(one);
    expect(() => importReviewedTwinAccess(d,doc(accepted()),true)).toThrow("unambiguous");
    d.exec("DELETE FROM twin_portal_setups WHERE buyer_id=3");
    importReviewedTwinAccess(d,doc(withheld()),true);
    d.exec(`CREATE TEMP TRIGGER fail_second_review BEFORE INSERT ON buyer_portal_twin_reviews WHEN NEW.buyer_id=2
      BEGIN SELECT RAISE(ABORT,'fixture rollback'); END`);
    grant(d);
    const before = review(d);
    expect(() => importReviewedTwinAccess(d,doc(accepted(1,1),accepted(2)),true)).toThrow();
    expect(review(d)).toEqual(before);
    expect(grants(d)).toEqual([1,1,1]);
  } finally { d.close(); }
});

test("mapped email and account reservations must be reconciled before a reviewed replacement reuses the same agency", () => {
  const d = fixture();
  try {
    const originalBuyers = d.query("SELECT * FROM buyers ORDER BY id").all();
    const originalMappings = d.query("SELECT * FROM twin_portal_setups ORDER BY buyer_id").all();
    importReviewedTwinAccess(d, doc(accepted()), true);
    grant(d);
    // Revoked or not-yet-reviewed Twin records still reserve their mailbox.
    d.query("UPDATE buyers SET email=?, revoked_at='fixture' WHERE id=2").run(` ${email(1).toUpperCase()} `);
    expect(() => importReviewedTwinAccess(d,doc(accepted(1,1)),true)).toThrow("mailbox conflicts");
    expect(() => importReviewedTwinAccess(d,doc(accepted(1,1,"replacement")),true)).toThrow("mailbox conflicts");
    expect(grants(d)).toEqual([1,1,1]);
    expect(importReviewedTwinAccess(d,doc(withheld(1,1)),true).applied).toBe(1);
    expect(grants(d)).toEqual([0,0,0]);
    expect(() => importReviewedTwinAccess(d,doc(accepted(1,2,"replacement")),true)).toThrow("mailbox conflicts");
    // Resolve the conflicting reservation outside the importer, only on this fixture.
    d.query("UPDATE buyers SET email=?, revoked_at=NULL WHERE id=2").run(email(2));
    importReviewedTwinAccess(d,doc(accepted(2,0,"replacement")),true);
    expect(() => importReviewedTwinAccess(d,doc(accepted(1,2,"replacement")),true)).toThrow("conflicts with another buyer");
    importReviewedTwinAccess(d,doc(withheld(2,1)),true);
    expect(importReviewedTwinAccess(d,doc(accepted(1,2,"replacement")),true).applied).toBe(1);
    expect(review(d)).toMatchObject([{buyer_id:1,subject:"replacement",revision:3},{buyer_id:2,subject:null,revision:2}]);
    expect(d.query("SELECT * FROM buyers ORDER BY id").all()).toEqual(originalBuyers);
    expect(d.query("SELECT * FROM twin_portal_setups ORDER BY buyer_id").all()).toEqual(originalMappings);
    grant(d);
    expect(() => importReviewedTwinAccess(d,doc(accepted()),true)).toThrow();
    expect(grants(d)).toEqual([1,1,1]);
  } finally { d.close(); }
});

test("legacy review rows acquire a version only on change; direct trusted writer increments the same revision", () => {
  const d = fixture();
  try {
    d.exec(`CREATE TABLE buyer_portal_twin_reviews (
      buyer_id INTEGER PRIMARY KEY REFERENCES buyers(id) ON DELETE CASCADE,twin_id TEXT NOT NULL UNIQUE,subject TEXT UNIQUE,email TEXT,
      CHECK((subject IS NULL)=(email IS NULL)))`);
    d.query("INSERT INTO buyer_portal_twin_reviews VALUES(?,?,?,?)").run(1,one.toUpperCase(),"fixture-account-1",email(1));
    expect(importReviewedTwinAccess(d,doc(withheld(1,1))).withheld).toBe(1);
    expect(d.query("SELECT 1 FROM pragma_table_info('buyer_portal_twin_reviews') WHERE name='revision'").get()).toBeNull();
    expect(importReviewedTwinAccess(d,doc(withheld(1,1)),true).applied).toBe(1);
    expect(review(d)).toMatchObject([{subject:null,revision:2}]);
    recordReviewedTwinAccess(accepted(1,2),d);
    expect(review(d)).toMatchObject([{subject:"fixture-account-1",revision:3}]);
  } finally { d.close(); }
});

test("CLI dry run leaves database and manifest bytes unchanged, emits no identity values and cannot create a missing database", () => {
  const dir = mkdtempSync(join(tmpdir(),"buyer-review-cli-"));
  try {
    const path = join(dir,"site.db"), missing = join(dir,"missing.db"), manifest = join(dir,"review.json");
    fixture(new Database(path,{create:true})).close();
    writeFileSync(manifest,JSON.stringify(doc(accepted())));
    const before = readFileSync(path), source = readFileSync(manifest);
    const run = (dbPath: string) => Bun.spawnSync([process.execPath,"buyer-portal-review-import.ts",dbPath,manifest],
      {cwd:join(import.meta.dir,".."),env:{}});
    const dry = run(path);
    expect(dry.exitCode).toBe(0);
    expect(JSON.parse(dry.stdout.toString())).toEqual({decisions:1,accepted:1,withheld:0,unchanged:0,applied:0});
    expect(dry.stdout.toString()).not.toContain(email(1));
    expect(dry.stdout.toString()).not.toContain("fixture-account");
    expect(dry.stdout.toString()).not.toContain(one.toUpperCase());
    expect(readFileSync(path)).toEqual(before);
    expect(readFileSync(manifest)).toEqual(source);
    expect(run(missing).exitCode).not.toBe(0);
    expect(existsSync(missing)).toBe(false);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
