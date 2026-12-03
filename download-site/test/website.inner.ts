import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SalesOffer, SalesPackage } from "../sales-offers";

const dir = mkdtempSync(join(tmpdir(), "website-export-"));
Object.assign(process.env, { DATA_DIR: dir, SITE_URL: "https://setup.example.test",
  SETUP_SECRET_KEY: Buffer.alloc(32, 6).toString("base64"),
  UNIFIED_LAUNCH_PLANNING: "1", UNIFIED_BUYER_PORTAL: "1" });
const { db, addBuyer, revokeBuyer } = await import("../lib");
const { addLaunchBuyer, getLaunchPlan } = await import("../launch-planning");
const { websiteFields, websitePreview, websiteDownload, websiteDocument, staticWebsitePresets } = await import("../website");
const { handleSalesOffer, readSalesOffer } = await import("../sales-offers");
afterAll(() => { db().close(); rmSync(dir, { recursive: true, force: true }); });
const a = addLaunchBuyer({ name: "Private company account A", owner: "Private person A",
  email: "private-mail-a@example.test", actor: "operator@example.test",
  plan: { brand: "Fictional Bright & Co", domain: "brand.example.test", website: "https://custom.example.test/website", websiteState: "published" } })!;
const b = addLaunchBuyer({ name: "Private company account B", owner: "Private person B",
  email: "private-mail-b@example.test", actor: "operator@example.test",
  plan: { brand: "Second fictional brand", domain: "second.example.test", website: "", websiteState: "pending" } })!;
const save = (offer: SalesOffer, packages: SalesPackage[]) => {
  const form = new URLSearchParams({ offerAction: "save", revision: String(offer.revision), inherited: offer.inherited ? "1" : "0" });
  for (let i = 0; i < 12; i++) for (const f of ["name", "price", "includes"] as const) form.set(f + "-" + i, packages[i]?.[f] ?? "");
  return form;
};
const publish = (offer: SalesOffer) => new URLSearchParams({ offerAction: "publish", revision: String(offer.revision), inherited: offer.inherited ? "1" : "0", websiteRevision: String(offer.websiteRevision) });
const pkg = (name: string): SalesPackage => ({ name, price: "A$123/month", includes: "Test reception service" });
function extractZip(bytes: Uint8Array): string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(view.getUint32(0, true)).toBe(0x04034b50);
  expect(view.getUint16(8, true)).toBe(0); // stored
  const size = view.getUint32(18, true), nameLen = view.getUint16(26, true);
  const decode = (part: Uint8Array) => new TextDecoder().decode(part);
  expect(decode(bytes.subarray(30, 30 + nameLen))).toBe("index.html");
  const offset = 30 + nameLen, central = offset + size;
  expect(view.getUint32(central, true)).toBe(0x02014b50);
  expect(view.getUint32(central + 20, true)).toBe(size);
  expect(decode(bytes.subarray(central + 46, central + 46 + nameLen))).toBe("index.html");
  const end = central + 46 + nameLen;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  expect(view.getUint16(end + 10, true)).toBe(1);
  expect(view.getUint32(end + 16, true)).toBe(central);
  expect(bytes.length).toBe(end + 22);
  const contents = bytes.subarray(offset, central);
  let crc = 0xffffffff;
  for (const byte of contents) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  expect(view.getUint32(14, true)).toBe((crc ^ 0xffffffff) >>> 0);
  return decode(contents);
}

test("all seven standalone designs show only the reviewed public brand and match the portable ZIP", async () => {
  const before = getLaunchPlan(a.id);
  expect(websiteFields(a.id)).toEqual({ brand: "Fictional Bright & Co", domain: "brand.example.test", existingWebsite: "https://custom.example.test/website" });
  for (const p of staticWebsitePresets) {
    const preview = websitePreview(a.id, p.id)!;
    const download = websiteDownload(a.id, p.id)!;
    expect(preview.headers.get("content-security-policy")).toContain("sandbox");
    expect(preview.headers.get("cache-control")).toContain("no-store");
    expect(download.headers.get("content-disposition")).toBe('attachment; filename="fictional-bright-co-website.zip"');
    const html = await preview.text();
    expect(html).toContain("Fictional Bright &amp; Co");
    expect(html).toContain("brand.example.test");
    expect(html).not.toContain("Private person");
    expect(html).not.toContain("private-mail");
    expect(html).not.toContain("private company");
    expect(html).not.toContain(a.code);
    expect(html).not.toContain("setup.example.test");
    expect(html).not.toContain("custom.example.test"); // preserve separately; never reuse as generated asset
    expect(html).not.toContain("Second fictional");
    expect(html).not.toMatch(/<script\b|<iframe\b|https?:\/\//i);
    expect(extractZip(new Uint8Array(await download.arrayBuffer()))).toBe(html);
  }
  expect(getLaunchPlan(a.id)).toEqual(before); // custom/published website and plan untouched
  const standalone = websiteDocument(a.id, "lottie")!;
  expect(staticWebsitePresets).toHaveLength(7);
  expect(standalone).toContain("lottie-hero");
  expect(standalone).toContain("Every call, answered.");
  expect(standalone).toContain("From first hello to booked.");
  expect(standalone).toContain("Fictional calendar outcome");
  expect(standalone).toContain('id="industries"');
  expect(standalone).toContain('<svg');
  expect(standalone).not.toContain("covefield");
  expect(websitePreview(a.id, "unknown")).toBeNull();
});

test("website pricing projects only the same buyer's last explicit publication", async () => {
  const d = db();
  expect(handleSalesOffer(d, a.id, save(readSalesOffer(d, a.id), [pkg("Draft <name>")])).ok).toBe(true);
  expect(websiteDocument(a.id)).not.toContain("Draft");
  expect(handleSalesOffer(d, b.id, save(readSalesOffer(d, b.id), [pkg("OTHER PUBLIC OFFER")])).ok).toBe(true);
  expect(handleSalesOffer(d, b.id, publish(readSalesOffer(d, b.id))).ok).toBe(true);
  expect(websiteDocument(a.id)).not.toContain("OTHER PUBLIC OFFER");
  expect(handleSalesOffer(d, a.id, publish(readSalesOffer(d, a.id))).ok).toBe(true);
  expect(handleSalesOffer(d, a.id, save(readSalesOffer(d, a.id), [pkg("NEW PRIVATE DRAFT")])).ok).toBe(true);
  const html = await websitePreview(a.id)!.text();
  expect(html).toContain("Draft &lt;name&gt;");
  expect(html).toContain("A$123/month");
  expect(html).not.toContain("NEW PRIVATE DRAFT");
  expect(html).not.toContain("OTHER PUBLIC OFFER");
  const lottie = websiteDocument(a.id, "lottie")!;
  expect(lottie).toContain("Draft &lt;name&gt;");
  expect(lottie).not.toContain("NEW PRIVATE DRAFT");
  expect(lottie).not.toContain("OTHER PUBLIC OFFER");
  expect(extractZip(new Uint8Array(await websiteDownload(a.id, "lottie")!.arrayBuffer()))).toBe(lottie);
  expect(extractZip(new Uint8Array(await websiteDownload(a.id)!.arrayBuffer()))).toBe(html);
});

test("no public brand falls back to private account data; inactive rows and flag-off produce nothing", () => {
  const privateOnly = addBuyer("Never publish this private name", "never-publish@example.test");
  expect(websiteFields(privateOnly.id)).toBeNull();
  expect(websiteDownload(privateOnly.id)).toBeNull();
  revokeBuyer(b.id);
  expect(websitePreview(b.id)).toBeNull();
  process.env.UNIFIED_LAUNCH_PLANNING = "0";
  process.env.UNIFIED_BUYER_PORTAL = "0";
  expect(websitePreview(a.id)).toBeNull();
  expect(websiteDownload(a.id)).toBeNull();
});
