// A local provisioning receipt establishes which installation belongs to a Twin workspace.
// It can predate invitation acceptance. Only a trusted inventory importer may supply the
// reviewed identity below. There is deliberately no HTTP route for writing it.
import { db } from "./lib";

// SQLite can reuse buyers.id after deletion. Pin the pilot to the original row
// with its existing code fingerprint as well. The fingerprint grants no access.
const pilotScope = /^buyer:([1-9]\d{0,14}):([a-f0-9]{64})$/;

export function sageBuyerPortalEnabled() {
  const scope = process.env.UNIFIED_BUYER_PORTAL ?? "";
  return scope === "1" || pilotScope.test(scope);
}

function hasTable(table: string) {
  return !!db().query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
}

function twinMapping(buyerId: number): string | null {
  if (!hasTable("twin_portal_setups")) return null;
  const row = db().query("SELECT portal_buyer_id FROM twin_portal_setups WHERE buyer_id = ?")
    .get(buyerId) as { portal_buyer_id: string } | null;
  return row?.portal_buyer_id ?? null;
}

type Review = { twin_id: string; subject: string | null; email: string | null };

function review(buyerId: number): Review | null {
  if (!hasTable("buyer_portal_twin_reviews")) return null;
  return db().query("SELECT twin_id, subject, email FROM buyer_portal_twin_reviews WHERE buyer_id = ?")
    .get(buyerId) as Review | null;
}

export function portalBuyerEligible(buyerId: number): boolean {
  const scope = process.env.UNIFIED_BUYER_PORTAL;
  if (scope !== "1") {
    const pilot = pilotScope.exec(scope ?? "");
    if (!pilot || pilot[1] !== String(buyerId) || !db().query("SELECT 1 FROM buyers WHERE id = ? AND code_hash = ?")
      .get(buyerId, Buffer.from(pilot[2], "hex"))) return false;
  }
  const mapped = twinMapping(buyerId);
  const stored = review(buyerId);
  if (!mapped && !stored) return true; // Sage-native record. Caller still checks mailbox, demo and revocation.
  if (!stored?.subject || stored.twin_id !== mapped) return false;
  return !!db().query("SELECT 1 FROM buyers WHERE id = ? AND lower(trim(email)) = ? AND revoked_at IS NULL AND demo = 0")
    .get(buyerId, stored.email);
}

type ReviewedTwinAccess = { buyerId: number; twinId: string } & (
  { state: "accepted"; subject: string; email: string } | { state: "withheld" }
);

/** Called only after reconciling the original stable IDs and verifying the authoritative invitation/account state.
 * Retain a withheld row so dropping a mapping cannot turn a reviewed Twin identity into a native Sage login.
 * Repeating the same decision leaves an active session alone. A changed decision invalidates outstanding grants.
 */
export function recordReviewedTwinAccess(input: ReviewedTwinAccess): void {
  const d = db();
  d.transaction(() => {
    if (!Number.isSafeInteger(input.buyerId) || input.buyerId < 1 || !input.twinId || twinMapping(input.buyerId) !== input.twinId)
      throw new Error("An exact existing Twin-to-Sage mapping is required.");
    if (input.state !== "accepted" && input.state !== "withheld") throw new Error("Unrecognised invitation state.");
    const subject = input.state === "accepted" ? input.subject : null;
    const email = input.state === "accepted" ? input.email.trim().toLowerCase() : null;
    if (input.state === "accepted" && (!subject || !subject.trim() || subject.length > 256 || !email ||
      !d.query("SELECT 1 FROM buyers WHERE id = ? AND lower(trim(email)) = ? AND revoked_at IS NULL AND demo = 0").get(input.buyerId, email)))
      throw new Error("The reviewed account must match the active buyer's mailbox.");

    d.exec(`CREATE TABLE IF NOT EXISTS buyer_portal_twin_reviews (
      buyer_id INTEGER PRIMARY KEY REFERENCES buyers(id) ON DELETE CASCADE,
      twin_id TEXT NOT NULL UNIQUE, subject TEXT UNIQUE, email TEXT,
      CHECK ((subject IS NULL) = (email IS NULL))
    )`);
    const prior = review(input.buyerId);
    if (prior && prior.twin_id !== input.twinId) throw new Error("Resolve the conflicting workspace mapping first.");
    if (prior && prior.subject === subject && prior.email === email) return;
    if (prior?.subject && subject) throw new Error("Withdraw the previous account before reviewing a replacement.");
    d.query(`INSERT INTO buyer_portal_twin_reviews (buyer_id,twin_id,subject,email) VALUES (?,?,?,?)
      ON CONFLICT(buyer_id) DO UPDATE SET subject=excluded.subject, email=excluded.email`)
      .run(input.buyerId, input.twinId, subject, email);
    // An inventory can be reviewed before either service is enabled or its auth tables have been created.
    for (const table of ["buyer_portal_codes", "buyer_portal_sessions"]) {
      if (hasTable(table)) d.query(`DELETE FROM ${table} WHERE buyer_id = ?`).run(input.buyerId);
    }
  }).immediate();
}
