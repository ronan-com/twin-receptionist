// A local provisioning receipt establishes which installation belongs to a Twin workspace.
// It can predate invitation acceptance. Only a trusted inventory importer may supply the
// reviewed identity below. There is deliberately no HTTP route for writing it.
import type { Database } from "bun:sqlite";
import { db } from "./lib";
import { inviteExpired } from "./invite-renewal";

// SQLite can reuse buyers.id after deletion. Pin the pilot to the original row
// with its existing code fingerprint as well. The fingerprint grants no access.
const pilotScope = /^buyer:([1-9]\d{0,14}):([a-f0-9]{64})$/;

export function sageBuyerPortalEnabled() {
  const scope = process.env.UNIFIED_BUYER_PORTAL ?? "";
  return scope === "1" || pilotScope.test(scope);
}

function hasTable(table: string, d = db()) {
  return !!d.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
}

function twinMapping(buyerId: number, d = db()): string | null {
  if (!hasTable("twin_portal_setups", d)) return null;
  const row = d.query("SELECT portal_buyer_id FROM twin_portal_setups WHERE buyer_id = ?")
    .get(buyerId) as { portal_buyer_id: string } | null;
  return row?.portal_buyer_id ?? null;
}

function unambiguousMapping(d: Database, buyerId: number, twinId: string): boolean {
  const count = d.query(`SELECT count(*) AS n FROM twin_portal_setups
    WHERE buyer_id = ? OR portal_buyer_id = ? COLLATE NOCASE`).get(buyerId, twinId) as { n: number };
  return count.n === 1;
}

type Review = { twin_id: string; subject: string | null; email: string | null; revision: number };
// Twin's launch email reservation applies to its mapped workspaces, including
// ones still waiting for acceptance or inactive. Native Sage rows already
// support legacy duplicate mailboxes through individual signed invitations.
function twinMailboxAvailable(d: Database, buyerId: number, email: string): boolean {
  return !d.query(`SELECT 1 FROM twin_portal_setups p JOIN buyers b ON b.id=p.buyer_id
    WHERE p.buyer_id<>? AND lower(trim(b.email))=?`).get(buyerId, email) &&
    (!hasTable(reviewTable, d) || !d.query(`SELECT 1 FROM buyer_portal_twin_reviews
      WHERE buyer_id<>? AND subject IS NOT NULL AND lower(trim(email))=?`).get(buyerId, email));
}
const reviewTable = "buyer_portal_twin_reviews";
const hasRevision = (d: Database) => !!d.query("SELECT 1 FROM pragma_table_info('buyer_portal_twin_reviews') WHERE name='revision'").get();

function review(buyerId: number, d = db()): Review | null {
  if (!hasTable(reviewTable, d)) return null;
  // The original schema has no revision. Its existing reviewed rows start at 1.
  return d.query(`SELECT twin_id, subject, email, ${hasRevision(d) ? "revision" : "1 AS revision"} FROM buyer_portal_twin_reviews WHERE buyer_id = ?`)
    .get(buyerId) as Review | null;
}

export function portalBuyerEligible(buyerId: number): boolean {
  const scope = process.env.UNIFIED_BUYER_PORTAL;
  if (scope !== "1") {
    const pilot = pilotScope.exec(scope ?? "");
    if (!pilot || pilot[1] !== String(buyerId) || !db().query("SELECT 1 FROM buyers WHERE id = ? AND code_hash = ?")
      .get(buyerId, Buffer.from(pilot[2], "hex"))) return false;
  }
  // A renewed unfinished invitation must not grant a portal session or the private
  // wizard after the installer itself stops accepting that link. Installed agencies
  // retain access under the same policy as their installer.
  if (inviteExpired({ id: buyerId })) return false;
  const mapped = twinMapping(buyerId);
  const stored = review(buyerId);
  if (mapped === null && !stored) return true; // Sage-native record. Caller still checks mailbox, demo and revocation.
  if (!mapped || !stored?.subject || !stored.email || stored.twin_id !== mapped ||
    !unambiguousMapping(db(), buyerId, mapped) || !twinMailboxAvailable(db(), buyerId, stored.email)) return false;
  return !!db().query("SELECT 1 FROM buyers WHERE id = ? AND lower(trim(email)) = ? AND revoked_at IS NULL AND demo = 0")
    .get(buyerId, stored.email);
}

export type ReviewedTwinAccess = { buyerId: number; twinId: string } & (
  { state: "accepted"; subject: string; email: string } | { state: "withheld" }
);

/** Shared preflight for the offline planner and writer. No schema or credential changes here. */
export function inspectReviewedTwinAccess(d: Database, input: ReviewedTwinAccess) {
  if (!Number.isSafeInteger(input.buyerId) || input.buyerId < 1 || !input.twinId ||
    twinMapping(input.buyerId, d) !== input.twinId ||
    !unambiguousMapping(d, input.buyerId, input.twinId) ||
    !d.query("SELECT 1 FROM buyers WHERE id=?").get(input.buyerId))
    throw new Error("An exact unambiguous existing Twin-to-Sage mapping is required.");
  if (input.state !== "accepted" && input.state !== "withheld") throw new Error("Unrecognised invitation state.");
  const subject = input.state === "accepted" ? input.subject : null;
  const email = input.state === "accepted" ? input.email.trim().toLowerCase() : null;
  if (input.state === "accepted" && (!subject || !subject.trim() || subject.length > 256 || !email ||
    !d.query("SELECT 1 FROM buyers WHERE id = ? AND lower(trim(email)) = ? AND revoked_at IS NULL AND demo = 0").get(input.buyerId, email)))
    throw new Error("The reviewed account must match the active buyer's mailbox.");
  if (email && !twinMailboxAvailable(d, input.buyerId, email))
    throw new Error("The reviewed account mailbox conflicts with another mapped Twin workspace.");

  const prior = review(input.buyerId, d);
  if (prior && (prior.twin_id !== input.twinId || !Number.isSafeInteger(prior.revision) || prior.revision < 1))
    throw new Error("Resolve the conflicting workspace mapping or review first.");
  if (hasTable(reviewTable, d) && d.query(`SELECT 1 FROM buyer_portal_twin_reviews
    WHERE buyer_id<>? AND (twin_id=? COLLATE NOCASE OR (? IS NOT NULL AND subject=?))`)
    .get(input.buyerId, input.twinId, subject, subject))
    throw new Error("The reviewed workspace or account conflicts with another buyer.");
  const unchanged = !!prior && prior.subject === subject && prior.email === email;
  if (!unchanged && prior?.subject && subject) throw new Error("Withdraw the previous account before reviewing a replacement.");
  const revision = prior?.revision ?? 0;
  if (!unchanged && revision >= Number.MAX_SAFE_INTEGER) throw new Error("Review revision cannot advance.");
  return { subject, email, revision, unchanged };
}

/** Called only after reconciling the original stable IDs and verifying the authoritative invitation/account state.
 * Retain a withheld row so dropping a mapping cannot turn a reviewed Twin identity into a native Sage login.
 * Repeating the same decision leaves an active session alone. A changed decision invalidates outstanding grants.
 * The offline CLI additionally checks an expected revision and buyer fingerprint before calling this writer.
 */
export function recordReviewedTwinAccess(input: ReviewedTwinAccess, d = db()): void {
  d.transaction(() => {
    const current = inspectReviewedTwinAccess(d, input);
    if (current.unchanged) return;
    d.exec(`CREATE TABLE IF NOT EXISTS buyer_portal_twin_reviews (
      buyer_id INTEGER PRIMARY KEY REFERENCES buyers(id) ON DELETE CASCADE,
      twin_id TEXT NOT NULL UNIQUE, subject TEXT UNIQUE, email TEXT,
      revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
      CHECK ((subject IS NULL) = (email IS NULL))
    )`);
    if (!hasRevision(d))
      d.exec("ALTER TABLE buyer_portal_twin_reviews ADD COLUMN revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1)");
    // The previous executable can update these same rows during a rollback.
    // Its writer has no revision column in the UPDATE clause.
    d.exec(`CREATE TRIGGER IF NOT EXISTS buyer_review_legacy_revision
      AFTER UPDATE OF subject,email ON buyer_portal_twin_reviews
      WHEN NEW.revision=OLD.revision AND (NEW.subject IS NOT OLD.subject OR NEW.email IS NOT OLD.email)
      BEGIN
        UPDATE buyer_portal_twin_reviews SET revision=OLD.revision+1 WHERE buyer_id=NEW.buyer_id;
      END`);
    d.query(`INSERT INTO buyer_portal_twin_reviews (buyer_id,twin_id,subject,email,revision) VALUES (?,?,?,?,?)
      ON CONFLICT(buyer_id) DO UPDATE SET subject=excluded.subject,email=excluded.email,revision=excluded.revision`)
      .run(input.buyerId, input.twinId, current.subject, current.email, current.revision + 1);
    // An inventory can be reviewed before either service is enabled or its auth tables have been created.
    for (const table of ["buyer_portal_codes", "buyer_portal_sessions"]) {
      if (hasTable(table, d)) d.query(`DELETE FROM ${table} WHERE buyer_id = ?`).run(input.buyerId);
    }
  }).immediate();
}
