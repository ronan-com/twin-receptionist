import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importSalesOffers } from "../sales-offer-import";
import { readSalesOffer, getPublishedSalesOffer, handleSalesOffer, type SalesPackage } from "../sales-offers";

const a = "255b420f-dbc9-422d-8c42-464536f8bbed", b = "44380933-fa13-4697-aa51-ddcfa748b998";
const pkg = (name: string): SalesPackage => ({ name, price: "A$199/month", includes: "Fictional reception package\nIncludes call summaries." });
const fingerprint = (id: number) => Buffer.alloc(32, id).toString("hex");
function seed(d: Database) {
  d.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE buyers(id INTEGER PRIMARY KEY, code_hash BLOB NOT NULL, revoked_at TEXT, demo INTEGER);
    CREATE TABLE twin_portal_setups(portal_buyer_id TEXT PRIMARY KEY, buyer_id INTEGER NOT NULL);
  `);
  for (const i of [1, 2, 3, 4]) d.query("INSERT INTO buyers VALUES (?, ?, NULL, 0)").run(i, Buffer.alloc(32, i));
  d.query("INSERT INTO twin_portal_setups VALUES (?,?)").run(a, 1);
  d.query("INSERT INTO twin_portal_setups VALUES (?,?)").run(b, 2);
}
const fixture = () => { const d = new Database(":memory:"); seed(d); return d; };
const doc = () => ({
  offers: [
    { id: "standard", packages: [pkg("Standard first"), pkg("Standard second")], revision: 7 },
    { id: "agency-" + a, packages: [pkg("Agency private draft"), pkg("Additional package")], revision: 12 },
  ],
  publishedOffers: [{ id: "agency.example.test", buyerId: a, packages: [pkg("Previous public offer")], revision: 5 }],
  reviewedLinks: [{ portalId: a, sageId: 1, sageCodeHash: fingerprint(1) }],
});
const schema = (d: Database) => d.query("SELECT name FROM sqlite_master WHERE name LIKE 'sales_offer_%' OR name='twin_sales_offer_imports' ORDER BY name").all();
function form(d: Database, buyerId: number, packages: SalesPackage[]) {
  const offer = readSalesOffer(d, buyerId);
  const f = new URLSearchParams({ offerAction: "save", revision: String(offer.revision), inherited: offer.inherited ? "1" : "0" });
  for (let i = 0; i < 12; i++) for (const field of ["name","price","includes"] as const) f.set(`${field}-${i}`, packages[i]?.[field] ?? "");
  return f;
}

test("dry run writes nothing; atomic import preserves explicit revisions, inheritance and distinct public snapshot", () => {
  const d = fixture();
  try {
    const source = doc();
    expect(importSalesOffers(d, source)).toEqual({ standard: 1, drafts: 1, published: 1, newOffers: 3, unchangedOffers: 0, appliedOffers: 0 });
    expect(schema(d)).toEqual([]);
    expect(importSalesOffers(d, source, true)).toMatchObject({ appliedOffers: 3, unchangedOffers: 0 });
    expect(readSalesOffer(d, null)).toMatchObject({ packages: source.offers[0].packages, revision: 7, inherited: false });
    expect(readSalesOffer(d, 1)).toMatchObject({ packages: source.offers[1].packages, revision: 12, inherited: false, websiteRevision: 5, websitePublished: false });
    expect(readSalesOffer(d, 2)).toMatchObject({ packages: source.offers[0].packages, revision: 7, inherited: true });
    expect(getPublishedSalesOffer(d, 1)).toEqual({ packages: source.publishedOffers[0].packages, revision: 5 });
    expect(getPublishedSalesOffer(d, 2)).toBeNull();
    const before = d.query("SELECT * FROM twin_sales_offer_imports ORDER BY kind").all();
    expect(importSalesOffers(d, source, true)).toMatchObject({ appliedOffers: 0, unchangedOffers: 3 });
    expect(d.query("SELECT * FROM twin_sales_offer_imports ORDER BY kind").all()).toEqual(before);
    expect(importSalesOffers(d, source)).toMatchObject({ newOffers: 0, unchangedOffers: 3 });
  } finally { d.close(); }
});

test("disagreeing source, local draft changes and pre-existing local values fail closed without partial writes", () => {
  const d = fixture();
  try {
    const source = doc();
    expect(handleSalesOffer(d, 1, form(d, 1, [pkg("Local draft")])).ok).toBe(true);
    expect(() => importSalesOffers(d, source, true)).toThrow("collides");
    expect(readSalesOffer(d, null).revision).toBe(0);
    expect(getPublishedSalesOffer(d, 1)).toBeNull();
    expect(readSalesOffer(d, 1).packages).toEqual([pkg("Local draft")]);
  } finally { d.close(); }
  const fresh = fixture();
  try {
    importSalesOffers(fresh, doc(), true);
    const changed = doc(); changed.offers[1].revision++;
    expect(() => importSalesOffers(fresh, changed, true)).toThrow("earlier import");
    expect(handleSalesOffer(fresh, 1, form(fresh, 1, [pkg("New local draft")])).ok).toBe(true);
    const newer = readSalesOffer(fresh, 1);
    expect(newer.revision).toBe(13);
    expect(() => importSalesOffers(fresh, doc(), true)).toThrow("local values are preserved");
    expect(readSalesOffer(fresh, 1)).toEqual(newer);
    expect(getPublishedSalesOffer(fresh, 1)).toEqual({ packages: doc().publishedOffers[0].packages, revision: 5 });
  } finally { fresh.close(); }
});
test("ambiguous mapping, duplicate source IDs, stale fingerprint and revoked buyers reject atomically", () => {
  const d = fixture();
  try {
    const duplicate = doc(); duplicate.offers.push({ ...duplicate.offers[1], id: "agency-" + a.toUpperCase() });
    expect(() => importSalesOffers(d, duplicate, true)).toThrow("Duplicate");
    const stale = doc(); stale.reviewedLinks[0].sageCodeHash = fingerprint(2);
    expect(() => importSalesOffers(d, stale, true)).toThrow("fingerprint");
    const wrong = doc(); wrong.reviewedLinks[0].sageId = 2;
    expect(() => importSalesOffers(d, wrong, true)).toThrow("mapping");
    const noReview = doc(); noReview.reviewedLinks = [];
    expect(() => importSalesOffers(d, noReview, true)).toThrow("reviewed");
    const invalid = doc(); invalid.offers[1].revision = 0;
    expect(() => importSalesOffers(d, invalid, true)).toThrow("revision");
    d.query("INSERT INTO twin_portal_setups VALUES (?,?)").run(a.toUpperCase(), 3);
    expect(() => importSalesOffers(d, doc(), true)).toThrow("ambiguous");
    d.query("DELETE FROM twin_portal_setups WHERE buyer_id=3").run();
    d.query("UPDATE buyers SET revoked_at='revoked' WHERE id=1").run();
    expect(() => importSalesOffers(d, doc(), true)).toThrow("inactive");
    expect(schema(d)).toEqual([]);
  } finally { d.close(); }
});

test("publication-only data remains separate, and another source host cannot replace a prior receipt", () => {
  const d = fixture();
  try {
    const source = doc(); source.offers = [];
    expect(importSalesOffers(d, source, true)).toMatchObject({ published: 1, appliedOffers: 1 });
    expect(readSalesOffer(d, 1)).toMatchObject({ revision: 0, inherited: true, websiteRevision: 5 });
    expect(getPublishedSalesOffer(d, 1)).toEqual({ packages: source.publishedOffers[0].packages, revision: 5 });
    const replacement = doc(); replacement.offers = []; replacement.publishedOffers[0].id = "different.example.test";
    expect(() => importSalesOffers(d, replacement, true)).toThrow("collides");
    expect(getPublishedSalesOffer(d, 1)).toEqual({ packages: source.publishedOffers[0].packages, revision: 5 });
  } finally { d.close(); }
});

test("CLI default opens existing DB read-only and emits only counts", async () => {
  const dir = mkdtempSync(join(tmpdir(), "offer-migration-"));
  const path = join(dir, "site.db"), inventory = join(dir, "sales.json");
  try {
    const d = new Database(path); seed(d); d.close();
    writeFileSync(inventory, JSON.stringify(doc()));
    const original = readFileSync(path);
    const cmd = [process.execPath, join(import.meta.dir, "..", "sales-offer-import.ts"), path, inventory];
    const dry = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, code] = await Promise.all([new Response(dry.stdout).text(), new Response(dry.stderr).text(), dry.exited]);
    expect(code).toBe(0);
    expect(stderr).toBe("");
    expect(JSON.parse(stdout)).toMatchObject({ newOffers: 3, appliedOffers: 0 });
    expect(stdout).not.toContain("Previous public offer");
    expect(readFileSync(path).equals(original)).toBe(true);
    const apply = Bun.spawn([...cmd, "--apply"], { stdout: "pipe", stderr: "pipe" });
    const [out, err, result] = await Promise.all([new Response(apply.stdout).text(), new Response(apply.stderr).text(), apply.exited]);
    expect(result).toBe(0);
    expect(err).toBe("");
    expect(JSON.parse(out)).toMatchObject({ appliedOffers: 3 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
