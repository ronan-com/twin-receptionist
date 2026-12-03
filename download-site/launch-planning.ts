import { addBuyer, db, extractCode, findBuyer, now, sha256, type Buyer } from "./lib";
import { updateSetup } from "./store";
import { brandError, parseLaunchPlan, validBrand, type LaunchPlan } from "./launch-fields";
export { BRAND_MAX, launchPlanningEnabled, parseLaunchPlan, websiteStates, type LaunchPlan } from "./launch-fields";

export type TwinDetails = { id: string; brand: string | null; domain: string | null; website: string | null;
  status: string | null; invitation: string | null };
function hasTable(name: string, d = db()): boolean {
  return !!d.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

export function launchRecord(buyerId: number, d = db()) {
  const link = hasTable("twin_portal_setups", d) ? d.query(`SELECT p.portal_buyer_id AS id,
    (SELECT count(*) FROM twin_portal_setups other WHERE other.portal_buyer_id = p.portal_buyer_id COLLATE NOCASE) AS copies
    FROM twin_portal_setups p WHERE p.buyer_id = ?`).get(buyerId) as { id: string; copies: number } | null : null;
  const twin = link?.copies === 1 && hasTable("twin_launch_buyers", d)
    ? d.query("SELECT * FROM twin_launch_buyers WHERE id = ?").get(link.id) as TwinDetails | null : null;
  const local = hasTable("agency_launch_plan", d) ? d.query(
    "SELECT domain, website, website_state AS websiteState FROM agency_launch_plan WHERE buyer_id = ?"
  ).get(buyerId) as LaunchPlan | null : null;
  const brand = hasTable("agency_launch_brand", d) ? d.query(
    "SELECT brand FROM agency_launch_brand WHERE buyer_id = ?"
  ).get(buyerId) as { brand: string } | null : null;
  // Prior releases only stored explicit saves. Preserve those rows, including saved blanks.
  const ownership = hasTable("agency_launch_overrides", d) ? d.query(
    "SELECT brand, domain, website FROM agency_launch_overrides WHERE buyer_id = ?"
  ).get(buyerId) as { brand: number; domain: number; website: number } | null : null;
  const owns = ownership ?? { brand: Number(!!brand), domain: Number(!!local), website: Number(!!local) };
  const assigned = (owns.brand ? brand?.brand : twin?.brand) ?? "";
  const brandNeedsReview = !validBrand(assigned);
  const plan: LaunchPlan = {
    domain: (owns.domain ? local?.domain : twin?.domain) ?? "",
    website: (owns.website ? local?.website : twin?.website) ?? "",
    brand: brandNeedsReview ? "" : assigned,
    websiteState: local?.websiteState ?? "pending",
  };
  return { plan, twin, owns, brandNeedsReview, portalId: link?.id, linked: link?.copies === 1, conflict: !!link && link.copies !== 1 };
}

export function getLaunchPlan(buyerId: number): LaunchPlan {
  return launchRecord(buyerId).plan;
}

export function buyersNeedingReview(): TwinDetails[] {
  if (!hasTable("twin_launch_buyers")) return [];
  const condition = hasTable("twin_portal_setups") ? `WHERE NOT EXISTS
    (SELECT 1 FROM twin_portal_setups p WHERE p.portal_buyer_id = t.id COLLATE NOCASE)` : "";
  return db().query(`SELECT * FROM twin_launch_buyers t ${condition} ORDER BY id`).all() as TwinDetails[];
}

export const planRevision = (plan: LaunchPlan) => sha256(JSON.stringify(plan)).toString("hex");

function writePlan(buyerId: number, plan: LaunchPlan, actor: string, before: ReturnType<typeof launchRecord>) {
  if (!validBrand(plan.brand ?? "")) throw new Error(brandError);
  const d = db();
  d.exec(`CREATE TABLE IF NOT EXISTS agency_launch_plan (
    buyer_id INTEGER PRIMARY KEY REFERENCES buyers(id) ON DELETE CASCADE,
    domain TEXT NOT NULL,
    website TEXT NOT NULL,
    website_state TEXT NOT NULL CHECK (website_state IN ('pending', 'building', 'published')),
    updated_by TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  d.exec(`CREATE TABLE IF NOT EXISTS agency_launch_brand (
    buyer_id INTEGER PRIMARY KEY REFERENCES buyers(id) ON DELETE CASCADE,
    brand TEXT NOT NULL
  )`);
  d.query("INSERT INTO agency_launch_brand (buyer_id, brand) VALUES (?, ?) ON CONFLICT (buyer_id) DO UPDATE SET brand=excluded.brand").run(buyerId, plan.brand || "");
  d.query(`INSERT INTO agency_launch_plan (buyer_id, domain, website, website_state, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (buyer_id) DO UPDATE SET
      domain=excluded.domain, website=excluded.website, website_state=excluded.website_state,
      updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
    .run(buyerId, plan.domain, plan.website, plan.websiteState, actor, now());
  d.exec(`CREATE TABLE IF NOT EXISTS agency_launch_overrides (
    buyer_id INTEGER PRIMARY KEY REFERENCES buyers(id) ON DELETE CASCADE,
    brand INTEGER NOT NULL, domain INTEGER NOT NULL, website INTEGER NOT NULL
  );
  -- A rollback to the prototype can edit the plan without writing overrides.
  CREATE TRIGGER IF NOT EXISTS agency_launch_legacy_edit AFTER UPDATE OF domain, website, website_state ON agency_launch_plan
  BEGIN
    UPDATE agency_launch_overrides SET domain = domain OR NEW.domain <> OLD.domain,
      website = website OR NEW.website <> OLD.website OR NEW.website_state = 'published'
      WHERE buyer_id = NEW.buyer_id;
  END`);
  const owns = (field: "brand" | "domain" | "website") =>
    Number(before.owns[field] || (field === "brand" && before.brandNeedsReview) || (plan[field] ?? "") !== (before.plan[field] ?? ""));
  d.query(`INSERT INTO agency_launch_overrides(buyer_id, brand, domain, website) VALUES (?, ?, ?, ?)
    ON CONFLICT(buyer_id) DO UPDATE SET brand=excluded.brand, domain=excluded.domain, website=excluded.website`)
    .run(buyerId, owns("brand"), owns("domain"), plan.websiteState === "published" ? 1 : owns("website"));
}

export function saveLaunchPlan(buyerId: number, plan: LaunchPlan, actor: string) {
  db().transaction(() => writePlan(buyerId, plan, actor, launchRecord(buyerId))).immediate();
}

export function editLaunchPlan(buyerId: number, form: Record<string, string>, actor: string) {
  return db().transaction(() => {
    const before = launchRecord(buyerId);
    const current = before.plan;
    if (form.revision && form.revision !== planRevision(current))
      return { ok: false, status: 409, message: "The plan changed. Review the current details and save again." } as const;
    if (before.brandNeedsReview && form.launchBrand === undefined)
      return { ok: false, status: 400, message: brandError } as const;
    const parsed = parseLaunchPlan({ launchBrand: current.brand ?? "", launchDomain: current.domain,
      launchWebsite: current.website, launchWebsiteState: current.websiteState, ...form });
    if (!parsed.ok) return { ...parsed, status: 400 } as const;
    writePlan(buyerId, parsed.plan, actor, before);
    return { ok: true } as const;
  }).immediate();
}

/** Existing setup work stays on the original Sage buyer row. The launch metadata has no side effects. */
export function addLaunchBuyer(input: { name: string; owner: string; email: string; plan: LaunchPlan; actor: string; requestId?: string }): Buyer | null {
  return db().transaction(() => {
    if (input.requestId) {
      db().exec(`CREATE TABLE IF NOT EXISTS agency_create_requests (
        actor TEXT NOT NULL, request_id TEXT NOT NULL, buyer_id INTEGER REFERENCES buyers(id) ON DELETE SET NULL,
        PRIMARY KEY(actor, request_id))`);
      const prior = db().query("SELECT buyer_id FROM agency_create_requests WHERE actor = ? AND request_id = ?")
        .get(input.actor, input.requestId) as { buyer_id: number | null } | null;
      if (prior) return db().query("SELECT * FROM buyers WHERE id = ?").get(prior.buyer_id) as Buyer | null;
    }
    const b = addBuyer(input.name, input.email, false);
    updateSetup(b.id, x => { x.prefill = { ownerName: input.owner, ownerEmail: input.email, agencyName: input.name }; });
    saveLaunchPlan(b.id, input.plan, input.actor);
    if (input.requestId) db().query("INSERT INTO agency_create_requests(actor, request_id, buyer_id) VALUES (?, ?, ?)")
      .run(input.actor, input.requestId, b.id);
    return b;
  }).immediate();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Attach = { ok: true; buyer: Buyer } | { ok: false; status: 400 | 409; message: string };
const noMatch: Attach = { ok: false, status: 400, message: "No single private setup matches that setup link, code or stable ID. Nothing was changed." };

/** Resolves an existing private setup by its exact setup code (or link) or exact stable ID. Never by name or email. */
export function resolveExistingSetup(reference: string): Attach {
  const ref = reference.trim();
  let buyer: Buyer | null = null;
  if (UUID.test(ref)) {
    if (!hasTable("twin_portal_setups")) return noMatch;
    const rows = db().query("SELECT buyer_id FROM twin_portal_setups WHERE portal_buyer_id = ? COLLATE NOCASE").all(ref) as { buyer_id: number }[];
    if (rows.length !== 1) return rows.length ? { ok: false, status: 409, message: "That stable ID matches more than one setup. Review the mapping first." } : noMatch;
    buyer = db().query("SELECT * FROM buyers WHERE id = ?").get(rows[0].buyer_id) as Buyer | null;
  } else {
    const code = extractCode(ref);
    buyer = code ? findBuyer(code) : null;
  }
  if (!buyer) return noMatch;
  if (buyer.demo || buyer.revoked_at) return { ok: false, status: 409, message: "That setup is a test run or its link is turned off. Turn it back on first." };
  if (launchRecord(buyer.id).conflict) return { ok: false, status: 409, message: "That setup has a mapping that needs review." };
  const hasPlan = ["agency_launch_plan", "agency_launch_brand", "agency_launch_overrides"].some(t =>
    hasTable(t) && db().query(`SELECT 1 FROM ${t} WHERE buyer_id = ?`).get(buyer!.id));
  if (hasPlan) return { ok: false, status: 409, message: "That setup already has launch details. Open its agency page to edit them." };
  return { ok: true, buyer };
}

/** Adds launch details to an existing private setup instead of making a second agency. The buyer row, link and setup data stay as they are. */
export function attachLaunchBuyer(input: { reference: string; plan: LaunchPlan; actor: string; requestId?: string }): Attach {
  return db().transaction((): Attach => {
    if (input.requestId) {
      db().exec(`CREATE TABLE IF NOT EXISTS agency_create_requests (
        actor TEXT NOT NULL, request_id TEXT NOT NULL, buyer_id INTEGER REFERENCES buyers(id) ON DELETE SET NULL,
        PRIMARY KEY(actor, request_id))`);
      const prior = db().query("SELECT buyer_id FROM agency_create_requests WHERE actor = ? AND request_id = ?")
        .get(input.actor, input.requestId) as { buyer_id: number | null } | null;
      if (prior) {
        const again = prior.buyer_id ? db().query("SELECT * FROM buyers WHERE id = ?").get(prior.buyer_id) as Buyer | null : null;
        return again ? { ok: true, buyer: again } : { ok: false, status: 409, message: "That agency has been deleted. Reload to create another." };
      }
    }
    const found = resolveExistingSetup(input.reference);
    if (!found.ok) return found;
    // Blank form fields keep what the existing setup already has (for example imported details); they never wipe it.
    const before = launchRecord(found.buyer.id);
    if (before.brandNeedsReview && !input.plan.brand) return { ok: false, status: 409, message: "That setup's brand needs review. Enter the brand in the form." };
    const given = input.plan;
    const websiteState = given.websiteState !== "pending" ? given.websiteState : before.plan.websiteState;
    const website = given.website || before.plan.website;
    saveLaunchPlan(found.buyer.id, {
      brand: given.brand || before.plan.brand || "", domain: given.domain || before.plan.domain, website,
      websiteState: websiteState === "published" && !website ? "pending" : websiteState,
    }, input.actor);
    if (input.requestId) db().query("INSERT INTO agency_create_requests(actor, request_id, buyer_id) VALUES (?, ?, ?)")
      .run(input.actor, input.requestId, found.buyer.id);
    return found;
  }).immediate();
}
