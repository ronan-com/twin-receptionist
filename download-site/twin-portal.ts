import { BRAND_MAX, launchPlanningEnabled } from "./launch-fields";
import { addBuyer, db, setupLink, type Buyer } from "./lib";
import { updateSetup } from "./store";

// The only trusted issuer. The request never supplies an origin or destination.
const CLAIM_URL = "https://api-v2.appdeploy.ai/app/twin-technologies-business-launch-l4ljql/api/integration/installer-claim";
type PortalIdentity = { portalBuyerId: string; name: string; email: string; brandName: string };
type PortalResult = { portalBuyerId: string; setupUrl: string };
class PendingReview extends Error {}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const emailRe = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
});
const valid = (v: unknown): v is PortalIdentity => {
  if (!v || typeof v !== "object") return false;
  const p = v as Record<string, unknown>;
  return typeof p.portalBuyerId === "string" && uuid.test(p.portalBuyerId) &&
    typeof p.name === "string" && p.name.trim().length > 0 && p.name.length <= 100 &&
    typeof p.email === "string" && p.email.length <= 160 && emailRe.test(p.email) &&
    typeof p.brandName === "string" && p.brandName.length <= BRAND_MAX;
};

// This uses the existing buyer and prefill functions, exactly like the admin UI.
// A persistent unique mapping makes later retries return the same setup,
// without matching other buyers by email or ever reactivating a revoked setup.
export function createForPortalBuyer(identity: PortalIdentity): PortalResult {
  if (!valid(identity)) throw new Error("Invalid verified identity.");
  const d = db();
  d.exec(`CREATE TABLE IF NOT EXISTS twin_portal_setups (
    portal_buyer_id TEXT PRIMARY KEY,
    buyer_id INTEGER NOT NULL UNIQUE REFERENCES buyers(id),
    created_at TEXT NOT NULL
  )`);
  d.exec("BEGIN IMMEDIATE");
  try {
    const planning = launchPlanningEnabled();
    const id = identity.portalBuyerId;
    const mappings = planning
      ? d.query(`SELECT b.* FROM twin_portal_setups p LEFT JOIN buyers b ON b.id = p.buyer_id
          WHERE p.portal_buyer_id = ? COLLATE NOCASE LIMIT 2`).all(id) as Buyer[]
      : d.query("SELECT b.* FROM twin_portal_setups p JOIN buyers b ON b.id = p.buyer_id WHERE p.portal_buyer_id = ?").all(id) as Buyer[];
    const existing = mappings[0];
    if (mappings.length > 1 || (existing && !existing.id)) throw new Error("Existing setup must be reviewed by the owner.");
    if (existing) {
      if (existing.revoked_at || existing.demo || existing.email !== identity.email.toLowerCase())
        throw new Error("Existing setup must be reviewed by the owner.");
      d.exec("COMMIT");
      return { portalBuyerId: identity.portalBuyerId, setupUrl: setupLink(existing.code) };
    }
    // A known, unmatched inventory record may already have an unlinked Sage install.
    // Leave it in the review queue until its stable IDs have been verified.
    if (planning && d.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='twin_launch_buyers'").get()
      && d.query("SELECT 1 FROM twin_launch_buyers WHERE id=? COLLATE NOCASE").get(id))
      throw new PendingReview("This Twin buyer is waiting for operator review.");
    const name = identity.name.trim().replace(/[\r\n]/g, " ");
    const email = identity.email.toLowerCase();
    const agency = identity.brandName.trim().replace(/[\r\n]/g, " ");
    const buyer = addBuyer(agency || name, email, false);
    updateSetup(buyer.id, s => {
      s.prefill = { ownerName: name.slice(0, 80), ownerEmail: email, agencyName: agency };
    });
    d.query("INSERT INTO twin_portal_setups (portal_buyer_id, buyer_id, created_at) VALUES (?, ?, ?)")
      .run(identity.portalBuyerId, buyer.id, new Date().toISOString());
    d.exec("COMMIT");
    return { portalBuyerId: identity.portalBuyerId, setupUrl: setupLink(buyer.code) };
  } catch (e) {
    try { d.exec("ROLLBACK"); } catch { /* the original failure is more useful */ }
    throw e;
  }
}

async function consumeTicket(ticket: string): Promise<PortalIdentity | null> {
  const response = await fetch(CLAIM_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({ ticket }),
    redirect: "error",
    signal: AbortSignal.timeout(7000),
  });
  if (response.status === 401 || response.status === 403 || response.status === 409) return null;
  if (!response.ok) throw new Error("Portal authorization unavailable.");
  const value: unknown = await response.json();
  if (!valid(value)) throw new Error("Portal authorization unavailable.");
  return value;
}

// The public-facing route accepts no names, emails, buyer IDs or URLs from its caller.
// Only a confirmed, consumed one-use authorization may create an agency.
export async function twinProvision(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
    return json({ error: "Invalid request" }, 400);
  if (Number(req.headers.get("content-length") || 0) > 512)
    return json({ error: "Invalid request" }, 413);
  let ticket: unknown;
  try {
    const body = await req.text();
    if (body.length > 512) return json({ error: "Invalid request" }, 413);
    const payload = JSON.parse(body) as Record<string, unknown>;
    ticket = payload?.ticket;
    if (Object.keys(payload).length !== 1 || typeof ticket !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(ticket))
      return json({ error: "Invalid authorization" }, 403);
  } catch { return json({ error: "Invalid request" }, 400); }
  let identity: PortalIdentity | null;
  try { identity = await consumeTicket(ticket as string); }
  catch { return json({ error: "Authorization service temporarily unavailable" }, 503); }
  if (!identity) return json({ error: "Invalid authorization" }, 403);
  try { return json(createForPortalBuyer(identity)); }
  catch (error) {
    if (error instanceof PendingReview) return json({ code: "needs_review", error: error.message, retryable: false }, 409);
    return json({ error: "Private software setup could not be prepared" }, 409);
  }
}
