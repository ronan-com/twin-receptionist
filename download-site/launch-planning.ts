import { addBuyer, db, now, type Buyer } from "./lib";
import { updateSetup } from "./store";

export const launchPlanningEnabled = () => process.env.UNIFIED_LAUNCH_PLANNING === "1";
export const websiteStates = {
  pending: "Pending",
  building: "In build",
  published: "Published",
} as const;
type WebsiteState = keyof typeof websiteStates;
export type LaunchPlan = { domain: string; website: string; websiteState: WebsiteState };

export function parseLaunchPlan(form: Record<string, string>): { ok: true; plan: LaunchPlan } | { ok: false; message: string } {
  const domain = String(form.launchDomain || "").trim().toLowerCase().replace(/\.$/, "");
  if (domain && (domain.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(domain))) {
    return { ok: false, message: "Enter a domain such as example.com, without https:// or a path." };
  }
  let website = String(form.launchWebsite || "").trim();
  if (website) {
    try {
      if (website.length > 2048) throw new Error();
      const url = new URL(website);
      if (url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname.includes(".")) throw new Error();
      if (url.search || url.hash) throw new Error();
      website = url.toString();
    } catch { return { ok: false, message: "Enter a public website URL starting with https://, without tracking or private tokens." }; }
  }
  const websiteState = String(form.launchWebsiteState || "pending");
  if (!Object.hasOwn(websiteStates, websiteState)) return { ok: false, message: "Choose a valid website status." };
  if (websiteState === "published" && !website) return { ok: false, message: "Add a website URL before marking it published." };
  return { ok: true, plan: { domain, website, websiteState: websiteState as WebsiteState } };
}

function hasTable(name: string): boolean {
  return !!db().query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

export function getLaunchPlan(buyerId: number): LaunchPlan {
  const raw = hasTable("agency_launch_plan") ? db().query(
    "SELECT domain, website, website_state as websiteState FROM agency_launch_plan WHERE buyer_id = ?",
  ).get(buyerId) as LaunchPlan | null : null;
  return raw ?? { domain: "", website: "", websiteState: "pending" };
}

export function hasTwinWorkspace(buyerId: number): boolean {
  return hasTable("twin_portal_setups") &&
    !!db().query("SELECT 1 FROM twin_portal_setups WHERE buyer_id = ?").get(buyerId);
}

export function saveLaunchPlan(buyerId: number, plan: LaunchPlan, actor: string): void {
  const d = db();
  d.exec(`CREATE TABLE IF NOT EXISTS agency_launch_plan (
    buyer_id INTEGER PRIMARY KEY REFERENCES buyers(id) ON DELETE CASCADE,
    domain TEXT NOT NULL,
    website TEXT NOT NULL,
    website_state TEXT NOT NULL CHECK (website_state IN ('pending', 'building', 'published')),
    updated_by TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  d.query(`INSERT INTO agency_launch_plan (buyer_id, domain, website, website_state, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (buyer_id) DO UPDATE SET
      domain=excluded.domain, website=excluded.website, website_state=excluded.website_state,
      updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
    .run(buyerId, plan.domain, plan.website, plan.websiteState, actor, now());
}

/** Existing setup work stays on the original Sage buyer row. The launch metadata has no side effects. */
export function addLaunchBuyer(input: { name: string; owner: string; email: string; plan: LaunchPlan; actor: string }): Buyer {
  return db().transaction(() => {
    const b = addBuyer(input.name, input.email, false);
    updateSetup(b.id, x => { x.prefill = { ownerName: input.owner, ownerEmail: input.email, agencyName: input.name }; });
    saveLaunchPlan(b.id, input.plan, input.actor);
    return b;
  }).immediate();
}
