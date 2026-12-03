// Offline, reviewed import of v37 launch_sales_offers and
// launch_published_website_offers into the ordinary Sage offer projections.
// No application config, web routes, host publication, billing or network.
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { twinIdPattern } from "./launch-reconcile";
import { ensureSalesOfferStorage, readStoredSalesOffer, validSalesPackages, type SalesPackage } from "./sales-offers";

type Kind = "standard" | "draft" | "published";
type Destination = "sales_offer_standard" | "sales_offer_agency" | "sales_offer_published";
type Offer = { kind: Kind; sourceId: string; portalId: string | null; packages: SalesPackage[]; revision: number };
type ReviewedLink = { portalId: string; sageId: number; sageCodeHash?: string };
type Target = { kind: Kind; id: number; fingerprint: string; table: Destination; offer: Offer };
type Receipt = { kind: Kind; target_id: number; fingerprint: string; digest: string };
const hasTable = (d: Database, name: string) =>
  !!d.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const digest = (o: Offer) => createHash("sha256").update(JSON.stringify({
  kind: o.kind, sourceId: o.sourceId.toLowerCase(), portalId: o.portalId, packages: o.packages, revision: o.revision,
})).digest("hex");
function record(value: unknown, keys: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key => !keys.includes(key))) throw new Error("Invalid reviewed offer inventory record");
  return value as Record<string, unknown>;
}
function uuid(value: unknown): string {
  if (typeof value !== "string" || !twinIdPattern.test(value)) throw new Error("Invalid Twin buyer ID in reviewed offer inventory");
  return value.toLowerCase();
}
function positive(value: unknown, error: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) throw new Error(error);
  return value;
}
function offerFields(row: Record<string, unknown>) {
  const revision = positive(row.revision, "Invalid source offer revision");
  if (!validSalesPackages(row.packages)) throw new Error("Offer packages require review");
  const packages = row.packages.map(p => {
    record(p, ["name", "price", "includes"]);
    // Preserve exact v37 stored text and order. Do not trim, silently truncate,
    // or carry unrelated fields. Newline is permitted in public inclusions.
    for (const value of [p.name, p.price, p.includes]) {
      if (/[\u0000-\u0009\u000b-\u001f\u007f]/.test(value) ||
          /\b(authorization|api[_-]?key|token|secret|password|passwd|cookie)\b\s*[:=]\s*\S+/i.test(value) ||
          /\bbearer\s+[A-Za-z0-9._~+/=-]{12,}/i.test(value))
        throw new Error("Offer text requires review for invalid characters or sensitive values");
    }
    return { name: p.name, price: p.price, includes: p.includes };
  });
  return { packages, revision };
}
function host(value: unknown): string {
  if (typeof value !== "string" || value.length > 253 ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i.test(value) ||
      /(^|\.)(local|localhost|localdomain|internal)$/i.test(value)) throw new Error("Invalid source publication host ID");
  return value;
}
function parse(input: unknown) {
  const doc = record(input, ["offers", "publishedOffers", "reviewedLinks"]);
  if (!Array.isArray(doc.offers) || !Array.isArray(doc.publishedOffers) || !Array.isArray(doc.reviewedLinks))
    throw new Error("Offer inventory must contain offers, publishedOffers and reviewedLinks arrays");
  const links = new Map<string, ReviewedLink>(), sageIds = new Set<number>();
  for (const raw of doc.reviewedLinks) {
    const row = record(raw, ["portalId", "sageId", "sageCodeHash"]);
    const portalId = uuid(row.portalId), sageId = positive(row.sageId, "Invalid reviewed Sage buyer ID");
    const sageCodeHash = row.sageCodeHash;
    if (sageCodeHash !== undefined && (typeof sageCodeHash !== "string" || !/^[a-f0-9]{64}$/i.test(sageCodeHash)))
      throw new Error("Invalid reviewed Sage buyer fingerprint");
    if (links.has(portalId) || sageIds.has(sageId)) throw new Error("Duplicate or conflicting reviewed buyer links");
    links.set(portalId, { portalId, sageId, ...(sageCodeHash ? { sageCodeHash: (sageCodeHash as string).toLowerCase() } : {}) });
    sageIds.add(sageId);
  }
  const offers: Offer[] = [];
  const ids = new Set<string>(), publicationBuyers = new Set<string>();
  for (const raw of doc.offers) {
    const row = record(raw, ["id", "packages", "revision"]), id = row.id;
    if (typeof id !== "string" || (id !== "standard" && !id.startsWith("agency-"))) throw new Error("Invalid source draft offer ID");
    const portalId = id === "standard" ? null : uuid(id.slice(7));
    const key = "offer:" + id.toLowerCase();
    if (ids.has(key)) throw new Error("Duplicate source offer ID");
    ids.add(key);
    offers.push({ kind: portalId === null ? "standard" : "draft", sourceId: id, portalId, ...offerFields(row) });
  }
  for (const raw of doc.publishedOffers) {
    const row = record(raw, ["id", "buyerId", "packages", "revision"]);
    const sourceId = host(row.id), portalId = uuid(row.buyerId);
    const key = "published:" + sourceId.toLowerCase();
    if (ids.has(key) || publicationBuyers.has(portalId)) throw new Error("Conflicting source publication IDs or buyer assignments");
    ids.add(key);
    publicationBuyers.add(portalId);
    offers.push({ kind: "published", sourceId, portalId, ...offerFields(row) });
  }
  return { offers, links };
}

function resolve(d: Database, portalId: string, reviewed: ReviewedLink | undefined) {
  if (!reviewed || !hasTable(d, "twin_portal_setups")) throw new Error("Offers require a reviewed existing stable buyer mapping");
  const links = d.query("SELECT buyer_id FROM twin_portal_setups WHERE portal_buyer_id=? COLLATE NOCASE").all(portalId) as { buyer_id: number }[];
  if (links.length !== 1 || links[0].buyer_id !== reviewed.sageId ||
      (d.query("SELECT count(*) AS n FROM twin_portal_setups WHERE buyer_id=?").get(reviewed.sageId) as { n: number }).n !== 1)
    throw new Error("Offer buyer mapping is missing, ambiguous or differs from review");
  const buyer = d.query("SELECT code_hash FROM buyers WHERE id=? AND revoked_at IS NULL AND demo=0").get(reviewed.sageId) as { code_hash: Uint8Array } | null;
  if (!buyer || !(buyer.code_hash instanceof Uint8Array) || buyer.code_hash.length !== 32)
    throw new Error("Offer buyer is inactive or lacks a stable fingerprint");
  const fingerprint = Buffer.from(buyer.code_hash).toString("hex");
  if (reviewed.sageCodeHash && reviewed.sageCodeHash !== fingerprint) throw new Error("Offer buyer fingerprint differs from review");
  return { id: reviewed.sageId, fingerprint };
}
function target(d: Database, offer: Offer, links: Map<string, ReviewedLink>): Target {
  if (offer.kind === "standard") return { kind: offer.kind, id: 1, fingerprint: "", table: "sales_offer_standard", offer };
  const { id, fingerprint } = resolve(d, offer.portalId!, links.get(offer.portalId!));
  return { kind: offer.kind, id, fingerprint, table: offer.kind === "draft" ? "sales_offer_agency" : "sales_offer_published", offer };
}
function sameStored(d: Database, t: Target) {
  const row = readStoredSalesOffer(d, t.table, t.id);
  return !!row && row.revision === t.offer.revision && JSON.stringify(row.packages) === JSON.stringify(t.offer.packages);
}
function ensure(d: Database) {
  ensureSalesOfferStorage(d);
  // Independent receipt survives buyer deletion; a later replay must fail
  // instead of attaching old history to a newly reused numeric buyer ID.
  d.exec(`CREATE TABLE IF NOT EXISTS twin_sales_offer_imports (
    kind TEXT NOT NULL CHECK(kind IN ('standard','draft','published')),
    source_id TEXT COLLATE NOCASE NOT NULL, target_id INTEGER NOT NULL,
    fingerprint TEXT NOT NULL, digest TEXT NOT NULL,
    PRIMARY KEY(kind,source_id), UNIQUE(kind,target_id)
  )`);
}
function insert(d: Database, t: Target) {
  const column = t.kind === "standard" ? "id" : "buyer_id";
  d.query(`INSERT INTO ${t.table}(${column},packages,revision) VALUES(?,?,?)`)
    .run(t.id, JSON.stringify(t.offer.packages), t.offer.revision);
  d.query("INSERT INTO twin_sales_offer_imports(kind,source_id,target_id,fingerprint,digest) VALUES(?,?,?,?,?)")
    .run(t.kind, t.offer.sourceId, t.id, t.fingerprint, digest(t.offer));
}

/** Reviewed one-shot import. Dry runs write no rows/tables. Apply is atomic.
 * Existing local rows are never adopted/changed, even when coincidentally equal;
 * a receipt is required for idempotent repeats of exactly the original material. */
export function importSalesOffers(d: Database, input: unknown, apply = false) {
  const { offers, links } = parse(input);
  const operation = () => {
    const pending: Target[] = [];
    const targets = new Set<string>();
    let unchanged = 0;
    const receipts = hasTable(d, "twin_sales_offer_imports");
    for (const offer of offers) {
      const t = target(d, offer, links), key = t.kind + ":" + t.id;
      if (targets.has(key)) throw new Error("Multiple source offers target the same Sage offer");
      targets.add(key);
      const receipt = receipts ? d.query(
        "SELECT kind,target_id,fingerprint,digest FROM twin_sales_offer_imports WHERE kind=? AND source_id=? COLLATE NOCASE"
      ).get(t.kind, offer.sourceId) as Receipt | null : null;
      if (receipt) {
        if (receipt.target_id !== t.id || receipt.fingerprint !== t.fingerprint || receipt.digest !== digest(offer))
          throw new Error("Offer source or mapping conflicts with its earlier import");
        if (!sameStored(d, t)) throw new Error("Earlier imported offer has changed or disappeared; local values are preserved");
        unchanged++;
        continue;
      }
      if ((receipts && d.query("SELECT 1 FROM twin_sales_offer_imports WHERE kind=? AND target_id=?").get(t.kind, t.id)) ||
          readStoredSalesOffer(d, t.table, t.id))
        throw new Error("Source offer collides with an existing local or imported offer");
      pending.push(t);
    }
    if (apply && pending.length) {
      ensure(d);
      for (const t of pending) insert(d, t);
    }
    return {
      standard: offers.filter(o => o.kind === "standard").length,
      drafts: offers.filter(o => o.kind === "draft").length,
      published: offers.filter(o => o.kind === "published").length,
      newOffers: pending.length, unchangedOffers: unchanged, appliedOffers: apply ? pending.length : 0,
    };
  };
  const tx = d.transaction(operation);
  return apply ? tx.immediate() : tx.deferred();
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    if (args.length < 2 || args.length > 3 || (args.length === 3 && args[2] !== "--apply"))
      throw new Error("Usage: bun sales-offer-import.ts <existing-site.db> <offers.json> [--apply]");
    const apply = args[2] === "--apply";
    let input: unknown;
    try { input = JSON.parse(readFileSync(args[1], "utf8")); } catch { throw new Error("Offer inventory must be a readable JSON document"); }
    const d = new Database(args[0], { readonly: !apply, readwrite: apply, create: false, strict: true });
    try {
      d.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON");
      console.log(JSON.stringify(importSalesOffers(d, input, apply), null, 2));
    } finally { d.close(); }
  } catch (error) { console.error(error instanceof Error ? error.message : "Offer import failed"); process.exitCode = 1; }
}
