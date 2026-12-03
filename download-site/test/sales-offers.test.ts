import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { getPublishedSalesOffer, handleSalesOffer, readSalesOffer, renderSalesOffer, validSalesPackages, type SalesOffer, type SalesPackage } from "../sales-offers";

function fixture() {
  const db = new Database(":memory:");
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE buyers(id INTEGER PRIMARY KEY, revoked_at TEXT, demo INTEGER);
    INSERT INTO buyers VALUES (1,NULL,0),(2,NULL,0),(3,'revoked',0),(4,NULL,1);`);
  return db;
}
const p = (name: string): SalesPackage => ({ name, price: "A$100/month", includes: "Test inclusions" });
function save(offer: SalesOffer, packages: SalesPackage[]) {
  const form = new URLSearchParams({ offerAction: "save", revision: String(offer.revision), inherited: offer.inherited ? "1" : "0" });
  for (let i = 0; i < 12; i++) {
    for (const field of ["name", "price", "includes"] as const) form.set(`${field}-${i}`, packages[i]?.[field] ?? "");
  }
  return form;
}
function publish(offer: SalesOffer) {
  return new URLSearchParams({ offerAction: "publish", revision: String(offer.revision), inherited: offer.inherited ? "1" : "0",
    websiteRevision: String(offer.websiteRevision) });
}
const schema = (db: Database) => db.query("SELECT name FROM sqlite_master WHERE name LIKE 'sales_offer_%'").all();

test("offer reads and renders use the exact starting defaults without creating storage", () => {
  const d = fixture();
  try {
    const standard = readSalesOffer(d, null);
    expect(standard).toMatchObject({ inherited: false, revision: 0 });
    expect(standard.packages.map(x => x.name)).toEqual(["Call Answering", "Reception & Bookings", "Managed Reception"]);
    expect(readSalesOffer(d, 1)).toEqual({ ...standard, inherited: true });
    expect(getPublishedSalesOffer(d, 1)).toBeNull();
    const html = renderSalesOffer(d, 1, { action: "/buyer/packages", csrfField: "_csrf", csrfToken: 'a"b<' });
    expect(html).toContain('action="/buyer/packages"');
    expect(html).toContain('name="_csrf" value="a&quot;b&lt;"');
    expect(html).toContain("Reception &amp; Bookings");
    expect(html).not.toContain("Save publication snapshot");
    expect(schema(d)).toEqual([]);
  } finally { d.close(); }
});

test("standard revisions, inheritance and agency override are isolated and stale reads cannot overwrite", () => {
  const d = fixture();
  try {
    const initial = readSalesOffer(d, 1);
    expect(handleSalesOffer(d, null, save(readSalesOffer(d, null), [p("Standard 1")])).ok).toBe(true);
    expect(handleSalesOffer(d, 1, save(initial, [p("Too late")]))).toMatchObject({ status: 409 });
    const inherited = readSalesOffer(d, 1);
    const form = save(inherited, [p("  Private <name>  ")]);
    expect(handleSalesOffer(d, 1, form).ok).toBe(true);
    expect(handleSalesOffer(d, 1, form)).toMatchObject({ status: 409 });
    expect(readSalesOffer(d, 1)).toMatchObject({ inherited: false, revision: 1, packages: [p("Private <name>")] });
    expect(handleSalesOffer(d, null, save(readSalesOffer(d, null), [p("Standard 2")])).ok).toBe(true);
    expect(readSalesOffer(d, 2)).toMatchObject({ packages: [p("Standard 2")], inherited: true, revision: 2 });
    expect(readSalesOffer(d, 1).packages).toEqual([p("Private <name>")]);
    expect(renderSalesOffer(d, 1, { action: "/buyer/packages", csrfField: "_csrf", csrfToken: "fixture" })).toContain("Private &lt;name&gt;");
  } finally { d.close(); }
});

test("reject invalid offer fields and inactive buyers without creating any data", () => {
  const d = fixture();
  try {
    expect(validSalesPackages([])).toBe(false);
    expect(validSalesPackages(Array.from({ length: 13 }, () => p("Test")))).toBe(false);
    expect(validSalesPackages([p("x".repeat(81))])).toBe(false);
    expect(validSalesPackages([{ ...p("Test"), price: "x".repeat(141) }])).toBe(false);
    expect(validSalesPackages([{ ...p("Test"), includes: "x".repeat(1501) }])).toBe(false);
    const initial = readSalesOffer(d, 1);
    const bad = save(initial, [p("Test")]);
    bad.set("includes-0", "");
    expect(handleSalesOffer(d, 1, bad)).toMatchObject({ status: 400 });
    const duplicate = save(initial, [p("Test")]);
    duplicate.append("revision", "0");
    expect(handleSalesOffer(d, 1, duplicate)).toMatchObject({ status: 400 });
    const overflow = save(initial, [p("Test")]);
    overflow.set("name-12", "ignored?");
    expect(handleSalesOffer(d, 1, overflow)).toMatchObject({ status: 400 });
    for (const id of [3, 4, 999]) {
      expect(() => readSalesOffer(d, id)).toThrow();
      expect(handleSalesOffer(d, id, save(initial, [p("Test")]))).toMatchObject({ status: 403 });
      expect(getPublishedSalesOffer(d, id)).toBeNull();
    }
    expect(handleSalesOffer(d, 1, publish(initial))).toMatchObject({ status: 400 });
    expect(handleSalesOffer(d, null, publish(readSalesOffer(d, null)))).toMatchObject({ status: 403 });
    expect(schema(d)).toEqual([]);
  } finally { d.close(); }
});

test("explicit scoped publication snapshots are isolated from drafts and remain unchanged on stale submits", () => {
  const d = fixture();
  try {
    expect(handleSalesOffer(d, 1, save(readSalesOffer(d, 1), [p("First draft")])).ok).toBe(true);
    const first = readSalesOffer(d, 1);
    expect(getPublishedSalesOffer(d, 1)).toBeNull();
    expect(handleSalesOffer(d, 1, publish(first)).ok).toBe(true);
    expect(handleSalesOffer(d, 1, publish(first))).toMatchObject({ status: 409 });
    expect(getPublishedSalesOffer(d, 1)).toEqual({ packages: [p("First draft")], revision: 1 });
    expect(readSalesOffer(d, 1).websitePublished).toBe(true);
    expect(getPublishedSalesOffer(d, 2)).toBeNull();
    expect(handleSalesOffer(d, 1, save(readSalesOffer(d, 1), [p("New draft")])).ok).toBe(true);
    expect(readSalesOffer(d, 1).websitePublished).toBe(false);
    expect(handleSalesOffer(d, 1, publish(first))).toMatchObject({ status: 409 });
    expect(getPublishedSalesOffer(d, 1)?.packages).toEqual([p("First draft")]);
    expect(handleSalesOffer(d, 1, publish(readSalesOffer(d, 1))).ok).toBe(true);
    expect(getPublishedSalesOffer(d, 1)).toEqual({ packages: [p("New draft")], revision: 2 });
    d.exec("UPDATE buyers SET revoked_at='fixture' WHERE id=1");
    expect(getPublishedSalesOffer(d, 1)).toBeNull();
    d.exec("DELETE FROM buyers WHERE id=1; INSERT INTO buyers VALUES (1,NULL,0)");
    expect(readSalesOffer(d, 1)).toMatchObject({ inherited: true, revision: 0 });
    expect(getPublishedSalesOffer(d, 1)).toBeNull();
  } finally { d.close(); }
});
