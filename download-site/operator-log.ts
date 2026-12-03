import { db, now, type Buyer } from "./lib";

// Only handler-defined action names enter this log. Keep a generation alongside the agency
// ID because SQLite can reuse an ID after a deletion. No foreign key: history survives it.
export type ActionResult = { action: string; buyer?: Pick<Buyer, "id" | "created_at">; buyerId?: number; ok: boolean };
export function recordAction(actor: string, result: ActionResult) {
  try {
    db().exec(`CREATE TABLE IF NOT EXISTS admin_action_results (
      id INTEGER PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL,
      buyer_id INTEGER, agency_created_at TEXT, ok INTEGER NOT NULL, at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS admin_action_agency ON admin_action_results(buyer_id, agency_created_at, id)`);
    db().query(`INSERT INTO admin_action_results(actor, action, buyer_id, agency_created_at, ok, at)
      VALUES (?, ?, ?, coalesce(?, (SELECT created_at FROM buyers WHERE id = ?)), ?, ?)`).run(actor, result.action, result.buyer?.id ?? result.buyerId ?? null,
      result.buyer?.created_at ?? null, result.buyerId ?? null, Number(result.ok), now());
  } catch { console.error("[admin] Could not record action result"); }
}
export function recentActions(b: Buyer) {
  try {
    if (!db().query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='admin_action_results'").get()) return [];
    return db().query(`SELECT actor, action, ok, at FROM admin_action_results
      WHERE buyer_id = ? AND agency_created_at = ? ORDER BY id DESC LIMIT 30`).all(b.id, b.created_at) as
      { actor: string; action: string; ok: number; at: string }[];
  } catch { return null; }
}
