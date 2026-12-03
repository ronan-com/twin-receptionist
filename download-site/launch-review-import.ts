// Explicitly reviewed v37 launch checks transfer to an offline Sage database.
// No provider checks, mail, live network calls, login or installer changes.
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { launchChecks, launchReview, inspectLaunchReviewEvidence, editLaunchReview } from "./launch-review";
import { normalizeEmail, validPortalEmail } from "./buyer-portal-store";
import { twinIdPattern } from "./launch-reconcile";

const hash = /^[a-f0-9]{64}$/;
type CheckId = typeof launchChecks[number]["id"];
type Review = {
  portalId: string; sageId: number; sageCodeHash: string; sourceRevision: number;
  contactEmail: string; checks: CheckId[]; verified: boolean;
  brandName: string; websiteUrl: string; dashboardUrl: string; expectedRevision?: string;
};
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid launch review inventory");
  return value as Record<string, unknown>;
}
function safeText(value: unknown, max: number): string {
  if (typeof value !== "string" || value.length > max || /[\x00-\x1f\x7f]/.test(value))
    throw new Error("Invalid reviewed public details");
  return value;
}
function https(value: string, originOnly = false): string {
  if (!value) return "";
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || !u.hostname.includes(".") || u.username || u.password || u.port || u.search || u.hash ||
        (originOnly && u.pathname !== "/")) throw new Error();
    return originOnly ? u.origin : u.href;
  } catch { throw new Error("Invalid reviewed website or dashboard address"); }
}
function parse(input: unknown): Review[] {
  const doc = object(input);
  if (!Array.isArray(doc.reviews) || !doc.reviews.length) throw new Error("Inventory must contain reviewed launch records");
  const portals = new Set<string>(), buyers = new Set<number>();
  return doc.reviews.map(raw => {
    const r = object(raw);
    if (typeof r.portalId !== "string" || !twinIdPattern.test(r.portalId) ||
        typeof r.sageId !== "number" || !Number.isSafeInteger(r.sageId) || r.sageId < 1 ||
        typeof r.sageCodeHash !== "string" || !hash.test(r.sageCodeHash) ||
        typeof r.sourceRevision !== "number" || !Number.isSafeInteger(r.sourceRevision) || r.sourceRevision < 1 ||
        (r.expectedRevision !== undefined && (typeof r.expectedRevision !== "string" || !hash.test(r.expectedRevision))) ||
        r.evidenceReviewed !== true || typeof r.verified !== "boolean")
      throw new Error("Stable identity, source revision and explicit evidence review are required");
    const portal = r.portalId.toLowerCase();
    if (portals.has(portal) || buyers.has(r.sageId)) throw new Error("Duplicate launch review mapping");
    portals.add(portal); buyers.add(r.sageId);
    const contactEmail = normalizeEmail(safeText(r.contactEmail, 200));
    if (contactEmail && !validPortalEmail(contactEmail)) throw new Error("Invalid reviewed business mailbox");
    if (!Array.isArray(r.checks) || r.checks.length > launchChecks.length || new Set(r.checks).size !== r.checks.length ||
        !r.checks.every(c => launchChecks.some(item => item.id === c))) throw new Error("Invalid source launch checks");
    const checks = launchChecks.map(c => c.id).filter(c => (r.checks as unknown[]).includes(c));
    if (r.verified && checks.length !== launchChecks.length)
      throw new Error("Verified source handover requires all seven checks; otherwise re-verify");
    return {
      portalId: portal, sageId: r.sageId, sageCodeHash: r.sageCodeHash, sourceRevision: r.sourceRevision,
      contactEmail, checks, verified: r.verified, brandName: safeText(r.brandName, 60).trim(),
      websiteUrl: https(safeText(r.websiteUrl, 2048)), dashboardUrl: https(safeText(r.dashboardUrl, 2048), true),
      expectedRevision: r.expectedRevision as string | undefined,
    };
  });
}

const table = (d: Database, name: string) => !!d.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
function resolve(d: Database, r: Review) {
  if (!table(d, "twin_portal_setups")) throw new Error("Reviewed stable mappings are required");
  const matches = d.query("SELECT buyer_id,portal_buyer_id FROM twin_portal_setups WHERE buyer_id=? OR portal_buyer_id=? COLLATE NOCASE")
    .all(r.sageId, r.portalId) as { buyer_id: number; portal_buyer_id: string }[];
  if (matches.length !== 1 || matches[0].buyer_id !== r.sageId || matches[0].portal_buyer_id.toLowerCase() !== r.portalId ||
      !d.query("SELECT 1 FROM buyers WHERE id=? AND code_hash=? AND revoked_at IS NULL AND demo=0")
        .get(r.sageId, Buffer.from(r.sageCodeHash, "hex"))) throw new Error("Inactive, conflicting or changed launch review mapping");
}
const digest = ({ expectedRevision, ...data }: Review) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
type Receipt = { buyer_id: number; source_digest: string; destination_revision: string };
function receipt(d: Database, r: Review): Receipt | null {
  return table(d, "twin_launch_review_imports") ? d.query(
    "SELECT buyer_id,source_digest,destination_revision FROM twin_launch_review_imports WHERE portal_id=? COLLATE NOCASE"
  ).get(r.portalId) as Receipt | null : null;
}

/** Default read-only plan. Caller opens the explicitly approved offline DB.
 * No writes on dry-run, including schema; any conflict aborts the entire batch.
 * A dry run can supply current revision fingerprints, never public/private data. */
export function importLaunchReviews(d: Database, input: unknown, apply = false) {
  const rows = parse(input);
  const execute = () => {
    const planned: { portalId: string; sageId: number; expectedRevision: string; state: "import" | "unchanged" }[] = [];
    for (const r of rows) {
      resolve(d, r);
      const current = launchReview(r.sageId, d);
      const prior = receipt(d, r);
      const previous = table(d, "agency_launch_review") && !!d.query("SELECT 1 FROM agency_launch_review WHERE buyer_id=?").get(r.sageId);
      if (prior) {
        if (!previous || prior.buyer_id !== r.sageId || prior.source_digest !== digest(r) ||
            prior.destination_revision !== current.revision)
          throw new Error("A prior launch review import or its destination has changed; re-review independently");
        planned.push({ portalId: r.portalId, sageId: r.sageId, expectedRevision: current.revision, state: "unchanged" });
        continue;
      }
      if (previous) throw new Error("A local launch review already exists; no overwrite is permitted");
      if (r.expectedRevision && r.expectedRevision !== current.revision || apply && !r.expectedRevision)
        throw new Error("Pin the current destination revision from a dry run before applying");
      if (r.checks.length || r.verified) {
        const installation = inspectLaunchReviewEvidence(r.sageId, d);
        if (installation.blocked || !r.contactEmail || installation.brand !== r.brandName ||
            https(installation.website) !== r.websiteUrl || installation.dashboard !== r.dashboardUrl)
          throw new Error("Reviewed handover evidence does not match the ready destination; re-verification is required");
      }
      planned.push({ portalId: r.portalId, sageId: r.sageId, expectedRevision: current.revision, state: "import" });
    }
    if (apply) for (const r of rows.filter((_, i) => planned[i].state === "import")) {
      let current = launchReview(r.sageId, d);
      if (current.revision !== r.expectedRevision) throw new Error("Destination launch review changed during import");
      const contact = editLaunchReview(r.sageId, { mode: "contact", contactEmail: r.contactEmail, reviewRevision: current.revision }, "twin-reviewed-import", d);
      if (!contact.ok) throw new Error("Reviewed business mailbox cannot be imported");
      current = launchReview(r.sageId, d);
      const checks = Object.fromEntries(r.checks.map(c => ["check-" + c, "1"]));
      const result = editLaunchReview(r.sageId, { mode: "checks", reviewRevision: current.revision, verified: r.verified ? "1" : "0", ...checks }, "twin-reviewed-import", d);
      if (!result.ok) throw new Error("Reviewed launch checks cannot be imported");
      const saved = launchReview(r.sageId, d);
      if (saved.verified !== r.verified || saved.contactEmail !== r.contactEmail ||
          JSON.stringify(saved.checks) !== JSON.stringify(r.checks)) throw new Error("Imported launch review did not preserve the reviewed evidence");
      d.exec(`CREATE TABLE IF NOT EXISTS twin_launch_review_imports (
        portal_id TEXT COLLATE NOCASE PRIMARY KEY, buyer_id INTEGER NOT NULL UNIQUE REFERENCES buyers(id),
        source_digest TEXT NOT NULL, destination_revision TEXT NOT NULL)`);
      d.query("INSERT INTO twin_launch_review_imports(portal_id,buyer_id,source_digest,destination_revision) VALUES (?,?,?,?)")
        .run(r.portalId, r.sageId, digest(r), saved.revision);
    }
    const toImport = planned.filter(p => p.state === "import").length;
    return { planned, toImport, unchanged: planned.length - toImport, applied: apply ? toImport : 0 };
  };
  const transaction = d.transaction(execute);
  return apply ? transaction.immediate() : transaction.deferred();
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    if (args.length < 2 || args.length > 3 || (args[2] && args[2] !== "--apply"))
      throw new Error("Usage: bun launch-review-import.ts <existing-site.db> <reviews.json> [--apply]");
    const apply = args[2] === "--apply";
    let input: unknown;
    try { input = JSON.parse(readFileSync(args[1], "utf8")); } catch { throw new Error("Inventory must be valid JSON"); }
    const d = new Database(args[0], { readonly: !apply, readwrite: apply, create: false, strict: true });
    try {
      d.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON");
      console.log(JSON.stringify(importLaunchReviews(d, input, apply), null, 2));
    } finally { d.close(); }
  } catch (e) {
    console.error(e instanceof Error ? e.message : "Launch review import failed");
    process.exitCode = 1;
  }
}
