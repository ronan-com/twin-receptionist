import type { Database } from "bun:sqlite";

export type SalesPackage = { name: string; price: string; includes: string };
export type PublishedSalesOffer = { packages: SalesPackage[]; revision: number };
export type SalesOffer = {
  packages: SalesPackage[];
  revision: number;
  inherited: boolean;
  websiteRevision: number;
  websitePublished: boolean;
};
export type SalesOfferResult = { ok: true; message: string } | { ok: false; status: 400 | 403 | 409; message: string };

const defaults: SalesPackage[] = [
  { name: "Call Answering", price: "A$199/month · A$199 one-time setup",
    includes: "150 receptionist minutes per month. One business line with a custom greeting, answers to common questions, message taking and email summaries. Setup includes one test call. Additional minutes A$0.65 each. Prices include any applicable GST." },
  { name: "Reception & Bookings", price: "A$349/month · A$299 one-time setup",
    includes: "350 receptionist minutes per month. Includes Call Answering features plus booking, rescheduling and cancellation in one supported calendar, confirmation emails and transfer to one team number. Setup includes a test appointment. Additional minutes A$0.65 each. Prices include any applicable GST." },
  { name: "Managed Reception", price: "A$599/month · A$499 one-time setup",
    includes: "750 receptionist minutes per month. Includes Reception & Bookings features plus after-hours call handling rules, a monthly call review and one agreed greeting or routing update per month from your agency. Additional minutes A$0.65 each. Prices include any applicable GST." },
];
const fields = ["name", "price", "includes"] as const;
const limits = [80, 140, 1500];

export function validSalesPackages(value: unknown): value is SalesPackage[] {
  return Array.isArray(value) && value.length >= 1 && value.length <= 12 && value.every(item =>
    item && typeof item === "object" && fields.every((field, n) =>
      typeof item[field] === "string" && !!item[field].trim() && item[field].length <= limits[n]));
}

const clone = (items: SalesPackage[]) => items.map(({ name, price, includes }) => ({ name, price, includes }));
const table = (d: Database, name: string) => !!d.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const eligible = (d: Database, buyerId: number) => Number.isSafeInteger(buyerId) && buyerId > 0 &&
  !!d.query("SELECT 1 FROM buyers WHERE id=? AND revoked_at IS NULL AND demo=0").get(buyerId);

export function readStoredSalesOffer(d: Database, name: "sales_offer_standard" | "sales_offer_agency" | "sales_offer_published", id: number): PublishedSalesOffer | null {
  if (!table(d, name)) return null;
  const row = d.query(`SELECT packages, revision FROM ${name} WHERE ${name === "sales_offer_standard" ? "id" : "buyer_id"}=?`).get(id) as
    { packages: string; revision: number } | null;
  if (!row) return null;
  const packages: unknown = JSON.parse(row.packages);
  if (!validSalesPackages(packages) || !Number.isSafeInteger(row.revision) || row.revision < 1) throw new Error("Sales offer data needs review");
  return { packages: clone(packages), revision: row.revision };
}

/** Caller provides authenticated buyer ID, never an ID supplied by a browser. null is the operator standard. */
function read(d: Database, buyerId: number | null): SalesOffer {
  const owned = buyerId === null ? readStoredSalesOffer(d, "sales_offer_standard", 1) : readStoredSalesOffer(d, "sales_offer_agency", buyerId);
  const inherited = buyerId !== null && !owned;
  const source = inherited ? readStoredSalesOffer(d, "sales_offer_standard", 1) : owned;
  const packages = source?.packages ?? clone(defaults);
  const published = buyerId === null ? null : readStoredSalesOffer(d, "sales_offer_published", buyerId);
  return { packages, revision: source?.revision ?? 0, inherited, websiteRevision: published?.revision ?? 0,
    websitePublished: !!published && JSON.stringify(published.packages) === JSON.stringify(packages) };
}

/** Pure read: neither GET nor a missing draft creates tables or rows. */
export function readSalesOffer(d: Database, buyerId: number | null): SalesOffer {
  return d.transaction(() => {
    if (buyerId !== null && !eligible(d, buyerId)) throw new Error("An active buyer is required");
    return read(d, buyerId);
  }).deferred();
}

/** Internal projection for an authorized/bound website renderer. No public route, host binding or live publication here. */
export function getPublishedSalesOffer(d: Database, buyerId: number): PublishedSalesOffer | null {
  return d.transaction(() => eligible(d, buyerId) ? readStoredSalesOffer(d, "sales_offer_published", buyerId) : null).deferred();
}

export function ensureSalesOfferStorage(d: Database) {
  d.exec(`CREATE TABLE IF NOT EXISTS sales_offer_standard (
    id INTEGER PRIMARY KEY CHECK(id=1), packages TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0));
    CREATE TABLE IF NOT EXISTS sales_offer_agency (
      buyer_id INTEGER PRIMARY KEY REFERENCES buyers(id) ON DELETE CASCADE,
      packages TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0));
    CREATE TABLE IF NOT EXISTS sales_offer_published (
      buyer_id INTEGER PRIMARY KEY REFERENCES buyers(id) ON DELETE CASCADE,
      packages TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0));`);
}

type OfferForm = FormData | URLSearchParams;
const get = (form: OfferForm, field: string): string | null => {
  const values = form.getAll(field);
  return values.length === 1 && typeof values[0] === "string" ? values[0] : null;
};
function revision(form: OfferForm, field: string): number | null {
  const value = get(form, field);
  if (value === null || !/^(0|[1-9]\d{0,15})$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}
function formPackages(form: OfferForm): SalesPackage[] | null {
  const packages: SalesPackage[] = [];
  for (let i = 0; i < 12; i++) {
    const values = fields.map(field => get(form, `${field}-${i}`));
    if (values.some(v => v === null)) return null;
    const [name, price, includes] = values as string[];
    // Empty slots are optional; submitting a partially filled slot is invalid.
    if (!name.trim() && !price.trim() && !includes.trim()) continue;
    packages.push({ name, price, includes });
  }
  // Reject unexpected numbered fields instead of silently truncating extras.
  for (const key of form.keys()) if (/^(name|price|includes)-/.test(key) && !/^(name|price|includes)-(?:[0-9]|1[01])$/.test(key)) return null;
  if (!validSalesPackages(packages)) return null;
  return packages.map(p => ({ name: p.name.trim(), price: p.price.trim(), includes: p.includes.trim() }));
}
const bad = (message: string): SalesOfferResult => ({ ok: false, status: 400, message });
const forbidden = (): SalesOfferResult => ({ ok: false, status: 403, message: "An active buyer is required." });
const stale = (): SalesOfferResult => ({ ok: false, status: 409, message: "The offer has changed. Reload and review the current packages." });

/** Caller must check CSRF, session and feature flags before invoking. No external write or billing side effects. */
export function handleSalesOffer(d: Database, buyerId: number | null, form: OfferForm): SalesOfferResult {
  const action = get(form, "offerAction");
  const expected = revision(form, "revision");
  const inherited = get(form, "inherited");
  if (!["save", "publish"].includes(action ?? "") || expected === null || !["0", "1"].includes(inherited ?? ""))
    return bad("Invalid sales offer.");
  if (action === "publish" && buyerId === null) return forbidden();
  const packages = action === "save" ? formPackages(form) : null;
  if (action === "save" && !packages) return bad("Enter a name, price with payment terms and inclusions for 1–12 packages.");
  const website = action === "publish" ? revision(form, "websiteRevision") : null;
  if (action === "publish" && website === null) return bad("Invalid publication revision.");

  return d.transaction((): SalesOfferResult => {
    if (buyerId !== null && !eligible(d, buyerId)) return forbidden();
    const current = read(d, buyerId);
    if (current.revision !== expected || current.inherited !== (inherited === "1")) return stale();
    if (action === "publish") {
      if (current.inherited || current.revision === 0) return bad("Save your agency's own packages before publishing a snapshot.");
      if (current.websiteRevision !== website) return stale();
      if (current.websiteRevision >= Number.MAX_SAFE_INTEGER) return stale();
      ensureSalesOfferStorage(d);
      d.query(`INSERT INTO sales_offer_published(buyer_id,packages,revision) VALUES(?,?,?)
        ON CONFLICT(buyer_id) DO UPDATE SET packages=excluded.packages, revision=excluded.revision`)
        .run(buyerId, JSON.stringify(current.packages), current.websiteRevision + 1);
      return { ok: true, message: "Offer snapshot saved. No external website was changed." };
    }
    const next = current.inherited ? 1 : current.revision + 1;
    if (!Number.isSafeInteger(next)) return stale();
    ensureSalesOfferStorage(d);
    if (buyerId === null) {
      d.query(`INSERT INTO sales_offer_standard(id,packages,revision) VALUES(1,?,?)
        ON CONFLICT(id) DO UPDATE SET packages=excluded.packages, revision=excluded.revision`).run(JSON.stringify(packages), next);
    } else {
      d.query(`INSERT INTO sales_offer_agency(buyer_id,packages,revision) VALUES(?,?,?)
        ON CONFLICT(buyer_id) DO UPDATE SET packages=excluded.packages, revision=excluded.revision`).run(buyerId, JSON.stringify(packages), next);
    }
    return { ok: true, message: buyerId === null ? "Standard packages saved." : "Your agency packages are saved." };
  }).immediate();
}

const esc = (value: string) => value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
type RenderOptions = { action: string; csrfField: string; csrfToken: string };

export function renderSalesOffer(d: Database, buyerId: number | null, options: RenderOptions): string {
  const offer = readSalesOffer(d, buyerId);
  const input = (name: string, value: string) => `<input type="hidden" name="${esc(name)}" value="${esc(value)}">`;
  const hidden = input(options.csrfField, options.csrfToken) + input("revision", String(offer.revision)) + input("inherited", offer.inherited ? "1" : "0");
  const start = `<form method="post" action="${esc(options.action)}" class="body">${hidden}`;
  const rows = Array.from({ length: 12 }, (_, i) => {
    const p = offer.packages[i] ?? { name: "", price: "", includes: "" };
    const inner = `<div><label for="offer-name-${i}">Name</label><input id="offer-name-${i}" name="name-${i}" maxlength="80" value="${esc(p.name)}"></div>
      <div><label for="offer-price-${i}">Price and payment terms</label><input id="offer-price-${i}" name="price-${i}" maxlength="140" value="${esc(p.price)}"></div>
      <div><label for="offer-includes-${i}">Inclusions</label><textarea id="offer-includes-${i}" name="includes-${i}" maxlength="1500" rows="4">${esc(p.includes)}</textarea></div>`;
    return i < offer.packages.length ? `<fieldset><legend>Package ${i + 1}</legend>${inner}</fieldset>` :
      `<details><summary>Add package ${i + 1}</summary>${inner}</details>`;
  }).join("");
  return `<section class="card"><h2>${buyerId === null ? "Standard sales packages" : "Your agency sales packages"}</h2>
    <p>These offers describe sales pricing and services only. They do not change customer invoices, billing or payment links.</p>
    ${offer.inherited ? '<p>Using the standard packages. Saving will create a private agency-specific copy.</p>' : ""}
    <p>Use 1–12 packages. To remove a package, clear all three of its fields.</p>
    ${start}${input("offerAction", "save")}${rows}<button type="submit" class="btn p">Save packages</button></form>
    ${buyerId !== null && !offer.inherited ? `<h3>Website offer snapshot</h3><p>${offer.websitePublished ? "The saved snapshot matches your draft." : "Your latest draft has not been published to a snapshot."} This saves a separate snapshot for an authorized future website renderer; it will not change a live website.</p>
      ${start}${input("offerAction", "publish")}${input("websiteRevision", String(offer.websiteRevision))}<button type="submit" class="btn">Save publication snapshot</button></form>` : ""}</section>`;
}
