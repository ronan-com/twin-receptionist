import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { launchPlanningEnabled, parseLaunchPlan } from "./launch-fields";
import { reconcileAgencies, twinIdPattern, type AgencyLink } from "./launch-reconcile";

function object(value: unknown, message = "Invalid import document"): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(message);
  return value as Record<string, unknown>;
}
function twinId(value: unknown) {
  if (typeof value !== "string" || !twinIdPattern.test(value)) throw new Error("Invalid Twin buyer ID");
  return value.toLowerCase();
}
function optional(value: unknown, field: string): string | null {
  if (value == null) return null;
  if (typeof value !== "string") throw new Error(`Invalid ${field} field`);
  return value;
}
function state(value: unknown, field: string) {
  const label = optional(value, field)?.trim() ?? null;
  if (label && !/^[a-z0-9][a-z0-9 _-]{0,63}$/i.test(label)) throw new Error(`Invalid ${field} label`);
  return label;
}
function buyer(item: Record<string, unknown>, id: string) {
  const sourceBrand = item.brand && typeof item.brand === "object" ? object(item.brand, "Invalid brand field") : null;
  const brand = optional(sourceBrand ? sourceBrand.name : item.brand, "brand");
  const website = optional(item.website ?? item.websiteUrl, "website");
  const domain = optional(item.domain ?? sourceBrand?.domain, "domain");
  const parsed = parseLaunchPlan({ launchBrand: brand ?? "", launchDomain: domain ?? "", launchWebsite: website ?? "" });
  if (!parsed.ok) throw new Error(parsed.message);
  return { id, originalId: item.id as string, brand: brand?.trim() ?? null,
    domain: domain === null ? null : parsed.plan.domain, website: website === null ? null : parsed.plan.website,
    status: state(item.status, "status"), invitation: state(item.invitationState ?? item.inviteState, "invitation") };
}

export function importLaunchLinks(d: Database, input: unknown, apply = false) {
  if (!launchPlanningEnabled()) throw new Error("Launch planning is disabled");
  const doc = object(input);
  if (!Array.isArray(doc.buyers) || (doc.reviewedLinks !== undefined && !Array.isArray(doc.reviewedLinks))) throw new Error("Invalid import document");
  const buyers: ReturnType<typeof buyer>[] = [];
  const identities: { id: string }[] = [];
  const invalid: { row: number; portalId?: string; reason: string }[] = [];
  const blocked = new Set<string>();
  for (const [index, value] of doc.buyers.entries()) {
    let id: string | undefined;
    try {
      const item = object(value, "Buyer must be an object");
      id = twinId(item.id);
      identities.push({ id });
      buyers.push(buyer(item, id));
    } catch (error) {
      if (id) blocked.add(id);
      invalid.push({ row: index + 1, portalId: id, reason: error instanceof Error ? error.message : "Invalid buyer" });
    }
  }
  const reviewed: AgencyLink[] = (doc.reviewedLinks ?? []).map((value: unknown) => {
    const item = object(value);
    if (typeof item.sageId !== "number" || !Number.isSafeInteger(item.sageId) || item.sageId <= 0) throw new Error("Invalid Sage ID");
    return { portalId: twinId(item.portalId), sageId: item.sageId, source: "reviewed" };
  });
  const table = (name: string) => !!d.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  const run = () => {
    const reporting = table("sync_snapshots") ? "EXISTS (SELECT 1 FROM sync_snapshots s WHERE s.buyer_id = b.id)" : "0";
    const sage = (d.query(`SELECT id, revoked_at, demo, ${reporting} AS reports FROM buyers b ORDER BY id`).all() as
      { id: number; revoked_at: string | null; demo: number; reports: number }[])
      .map(b => ({ id: b.id, active: !b.revoked_at && !b.demo, reports: !!b.reports }));
    const existing: AgencyLink[] = table("twin_portal_setups") ? (d.query(
      "SELECT portal_buyer_id AS portalId, buyer_id AS sageId FROM twin_portal_setups"
    ).all() as { portalId: string; sageId: number }[]).map(l => ({ ...l, source: "existing" })) : [];
    // Reconcile every stable ID first. An invalid record still reserves both
    // ends of its links and disqualifies a duplicate with different casing.
    const plan = reconcileAgencies(sage, identities, [...existing, ...reviewed]);
    const matched = plan.matches.filter(l => !blocked.has(l.portalId));
    const unmatchedTwin = plan.unmatchedTwin.filter(id => !blocked.has(id));
    const eligible = new Set([...matched.map(l => l.portalId), ...unmatchedTwin]);
    let applied = 0;
    let saved = 0;
    if (apply && eligible.size) {
      const newLinks = matched.filter(l => l.source === "reviewed");
      if (newLinks.length) {
        d.exec(`CREATE TABLE IF NOT EXISTS twin_portal_setups (portal_buyer_id TEXT PRIMARY KEY,
          buyer_id INTEGER NOT NULL UNIQUE REFERENCES buyers(id), created_at TEXT NOT NULL)`);
        const insert = d.query("INSERT INTO twin_portal_setups (portal_buyer_id, buyer_id, created_at) VALUES (?, ?, ?)");
        const spellings = new Map(buyers.map(b => [b.id, b.originalId] as const));
        for (const l of newLinks) applied += insert.run(spellings.get(l.portalId)!, l.sageId, new Date().toISOString()).changes;
      }
      d.exec(`CREATE TABLE IF NOT EXISTS twin_launch_buyers (
        id TEXT COLLATE NOCASE PRIMARY KEY NOT NULL, brand TEXT, domain TEXT, website TEXT, status TEXT, invitation TEXT)`);
      // Source metadata lives apart from operator edits. Missing fields preserve a prior export.
      const write = d.query(`INSERT INTO twin_launch_buyers(id, brand, domain, website, status, invitation)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET
        brand=coalesce(excluded.brand, brand), domain=coalesce(excluded.domain, domain),
        website=coalesce(excluded.website, website), status=coalesce(excluded.status, status),
        invitation=coalesce(excluded.invitation, invitation)
        WHERE (excluded.brand IS NOT NULL AND excluded.brand IS NOT brand)
           OR (excluded.domain IS NOT NULL AND excluded.domain IS NOT domain)
           OR (excluded.website IS NOT NULL AND excluded.website IS NOT website)
           OR (excluded.status IS NOT NULL AND excluded.status IS NOT status)
           OR (excluded.invitation IS NOT NULL AND excluded.invitation IS NOT invitation)`);
      for (const b of buyers) {
        if (eligible.has(b.id)) saved += write.run(b.id, b.brand, b.domain, b.website, b.status, b.invitation).changes;
      }
    }
    return { matched, unmatchedTwin, unmatchedSage: plan.unmatchedSage,
      ambiguous: plan.issues, invalid, offline: plan.notReporting, applied, saved };
  };
  const transaction = d.transaction(run);
  return apply ? transaction.immediate() : transaction.deferred();
}

if (import.meta.main) {
  try {
    if (!launchPlanningEnabled()) throw new Error("Launch planning is disabled");
    const args = process.argv.slice(2);
    if (args.length < 2 || args.length > 3 || (args[2] && args[2] !== "--apply")) throw new Error("Usage: bun launch-import.ts <existing-site.db> <buyers.json> [--apply]");
    const apply = args[2] === "--apply";
    const source = readFileSync(args[1], "utf8");
    let input: unknown;
    try { input = JSON.parse(source); } catch { throw new Error("Inventory must be valid JSON"); }
    const d = new Database(args[0], { readonly: !apply, readwrite: apply, create: false, strict: true });
    try {
      d.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON");
      console.log(JSON.stringify(importLaunchLinks(d, input, apply), null, 2));
    } finally { d.close(); }
  } catch (e) { console.error(e instanceof Error ? e.message : "Import failed"); process.exitCode = 1; }
}
