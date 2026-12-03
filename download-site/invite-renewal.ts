// Operator-confirmed renewal of a buyer's private setup link. Only available with UNIFIED_LAUNCH_PLANNING.
// Existing links never expire: the 14-day limit is recorded only for a link issued by a renewal, in a new
// table the older build never reads. The buyer row, setup data and stored keys stay where they are.
import { db, hashCode, newCode, now, type Buyer } from "./lib";
import { launchPlanningEnabled } from "./launch-fields";

export const INVITE_DAYS = 14;
const hasTable = () => !!db().query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='agency_invite_expiry'").get();

export function inviteExpiry(buyerId: number): string | null {
  if (!hasTable()) return null;
  return (db().query("SELECT expires_at FROM agency_invite_expiry WHERE buyer_id = ?").get(buyerId) as { expires_at: string } | null)?.expires_at ?? null;
}

const phaseOf = (buyerId: number): string => {
  const row = db().query("SELECT data FROM setups WHERE buyer_id = ?").get(buyerId) as { data: string } | null;
  try { return String(JSON.parse(row?.data ?? "{}")?.phase ?? "idle"); } catch { return "idle"; }
};

/** True only for a renewed link past its date whose setup is not finished. A finished agency keeps its link for updates. */
export function inviteExpired(b: Pick<Buyer, "id">): boolean {
  const at = inviteExpiry(b.id);
  return !!at && Date.parse(at) <= Date.now() && phaseOf(b.id) !== "done";
}

type Result = { ok: true; link: string; expiresAt: string } | { ok: false; status: 400 | 404 | 409; message: string };
export function renewInvitation(buyerId: number, form: Record<string, string>, actor: string, linkOf: (code: string) => string): Result {
  if (!launchPlanningEnabled()) return { ok: false, status: 404, message: "Not available." };
  if (form.confirmRenew !== "1") return { ok: false, status: 400, message: "Confirm that the current link should stop working." };
  return db().transaction((): Result => {
    const b = db().query("SELECT * FROM buyers WHERE id = ?").get(buyerId) as Buyer | null;
    if (!b || b.demo) return { ok: false, status: 404, message: "No such agency." };
    if (b.revoked_at) return { ok: false, status: 409, message: "Turn the link back on before making a new one." };
    if (phaseOf(b.id) === "done") return { ok: false, status: 409, message: "This agency is installed and uses its link for updates. A new link is not offered." };
    if (String(process.env.UNIFIED_BUYER_PORTAL ?? "").startsWith(`buyer:${b.id}:`)) return { ok: false, status: 409, message: "This agency is pinned to a pilot by its current link. Review that first." };
    const code = newCode();
    if (form.inviteRevision && form.inviteRevision !== Buffer.from(b.code_hash).toString("hex"))
      return { ok: false, status: 409, message: "The invitation has already changed. Reload before making a new link." };
    const changed = db().query("UPDATE buyers SET code = ?, code_hash = ? WHERE id = ? AND code_hash = ? RETURNING id")
      .get(code, hashCode(code), b.id, b.code_hash);
    if (!changed) return { ok: false, status: 409, message: "The agency changed. Reload and try again." };
    // A provider sign-in started from the old link must not finish and land on the new one.
    for (const table of ["oauth_states", "buyer_portal_codes", "buyer_portal_sessions"]) {
      if (db().query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))
        db().query(`DELETE FROM ${table} WHERE buyer_id = ?`).run(b.id);
    }
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString();
    db().exec(`CREATE TABLE IF NOT EXISTS agency_invite_expiry (
      buyer_id INTEGER PRIMARY KEY REFERENCES buyers(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL, issued_by TEXT NOT NULL, issued_at TEXT NOT NULL)`);
    db().query(`INSERT INTO agency_invite_expiry (buyer_id, expires_at, issued_by, issued_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (buyer_id) DO UPDATE SET expires_at=excluded.expires_at, issued_by=excluded.issued_by, issued_at=excluded.issued_at`)
      .run(b.id, expiresAt, actor, now());
    return { ok: true, link: linkOf(code), expiresAt };
  }).immediate();
}
