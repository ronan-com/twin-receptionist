// Operator-attested handover, separate from installer health and from buyer authentication.
import { CODE_RE, db, now, PLAIN_AGENCY_NAME, sha256, type Buyer } from "./lib";
import { appUrlOf } from "./setup";
import type { SetupData } from "./store";
import { launchRecord, parseLaunchPlan } from "./launch-planning";
import { normalizeEmail, validPortalEmail } from "./buyer-portal-store";
import { esc } from "./pages";

export const launchChecks = [
  { id: "hosting", title: "Owner can access the software", detail: "Confirm the intended owner can sign in to their own dashboard and see the correct agency." },
  { id: "voice", title: "Receptionist is configured", detail: "Check the greeting, business name, hours and escalation destination for the test client." },
  { id: "number", title: "Telephone number", detail: "Make an authorised test call to the assigned number and confirm that it reaches the intended client." },
  { id: "calendar", title: "Calendar and bookings", detail: "Book, move and cancel an authorised test appointment. Verify each change in the intended calendar and connected business apps." },
  { id: "billing", title: "Customer payments are ready", detail: "Use a test client and Stripe test payment link. Verify the amount, intended recipient and billing state." },
  { id: "client", title: "Customer setup works", detail: "Invite a test client, verify its invitation and password recovery, and confirm access to the intended client dashboard." },
  { id: "call", title: "End-to-end test call", detail: "Confirm an authorised test call and booking in the dashboard, appropriate calendar and test mailbox." },
] as const;
type CheckId = typeof launchChecks[number]["id"];
type Stored = { contact_email: string; checks: string; verified: number; evidence: string; updated_at: string };
const tableExists = (name: string, d = db()) => !!d.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const hash = (value: unknown) => sha256(JSON.stringify(value)).toString("hex");
const blank: Stored = { contact_email: "", checks: "[]", verified: 0, evidence: "", updated_at: "" };

// Include only handover-relevant install identity, never provider secrets or telemetry.
const setupPaths = ["brand.productName", "brand.ownerEmail", "brand.ownerName", "brand.deferred", "prefill.agencyName",
  "prefill.ownerEmail", "prefill.ownerName", "domain.zone", "domain.host", "domainPending", "resultUrl", "tempUrl", "phase",
  "rw.projectId", "rw.appId", "rw.serviceDomain"] as const;

function evidence(buyerId: number, d = db()) {
  const b = d.query("SELECT * FROM buyers WHERE id=?").get(buyerId) as Buyer | null;
  const launch = launchRecord(buyerId, d);
  const row = d.query("SELECT data FROM setups WHERE buyer_id=?").get(buyerId) as { data: string } | null;
  let s: SetupData = { step: "welcome", phase: "idle" };
  if (row) try {
    const data = JSON.parse(row.data);
    if (data && typeof data === "object" && !Array.isArray(data)) s = data;
  } catch { /* Malformed setup is not ready. */ }
  const brand = launch.plan.brand || (s.brand?.deferred || s.brand?.productName === PLAIN_AGENCY_NAME ? "" : s.brand?.productName) || s.prefill?.agencyName || "";
  const website = parseLaunchPlan({ launchWebsite: launch.plan.website, launchWebsiteState: launch.plan.websiteState });
  const app = appUrlOf(s);
  let dashboard = "";
  try {
    const u = new URL(app);
    if (u.protocol === "https:" && !u.port && !u.username && !u.password &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(u.hostname) &&
      !/(^|\.)(localhost|local|internal|localdomain)$/.test(u.hostname) && !u.search && !u.hash) dashboard = u.origin;
  } catch { /* Installer has no usable dashboard. */ }
  const state = setupPaths.map(path => path.split(".").reduce<unknown>((value, key) =>
    value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined, s));
  const reason = !b || b.demo || b.revoked_at || launch.conflict || !CODE_RE.test(b.code) ? "An active, unambiguous private setup is needed."
    : launch.brandNeedsReview || !brand.trim() ? "Assign the business name."
    : !website.ok || !website.plan.website || website.plan.websiteState !== "published" ? "Record the published website."
    : !dashboard || s.domainPending ? "Finish the agency installation and confirm its dashboard address."
    : "";
  return { exists: !!b, brand, dashboard, website: website.ok ? website.plan.website : "", reason,
    revision: hash([b ? Buffer.from(b.code_hash).toString("hex") : "", b?.email, b?.name, b?.demo, b?.revoked_at,
      launch.plan, launch.portalId, launch.conflict, state]) };
}

/** The same handover evidence used by the native review, for an explicitly
 * opened offline database and a separate reviewed public contact mailbox. */
export function inspectLaunchReviewEvidence(buyerId: number, d = db()) {
  const { brand, dashboard, website, reason } = evidence(buyerId, d);
  return { brand, dashboard, website, blocked: reason };
}

export function launchReview(buyerId: number, d = db()) {
  const state = evidence(buyerId, d);
  const stored = tableExists("agency_launch_review", d) ? d.query(
    "SELECT contact_email,checks,verified,evidence,updated_at FROM agency_launch_review WHERE buyer_id=?"
  ).get(buyerId) as Stored | null : null;
  const row = stored ?? blank;
  const contactEmail = row.contact_email;
  const basis = hash([state.revision, contactEmail]);
  const blocked = state.reason || (!contactEmail ? "Add the business contact email." : !validPortalEmail(contactEmail) ? "Review the business contact email." : "");
  let saved: unknown[] = [];
  try { const v: unknown = JSON.parse(row.checks); if (Array.isArray(v)) saved = v; } catch { /* No checks trusted. */ }
  const checks = !blocked && row.evidence === basis ? launchChecks.map(c => c.id).filter(id => saved.includes(id)) : [];
  return { exists: state.exists, contactEmail, checks, verified: !blocked && checks.length === launchChecks.length && row.verified === 1,
    blocked, basis, revision: hash([basis, row.checks, row.verified, row.evidence, row.updated_at]) };
}

// The dynamic evidence comparison also protects against imports and older binaries.
// When available, change triggers clear previous tests even if an operator later restores the old value.
function tables(d = db()) {
  d.exec(`CREATE TABLE IF NOT EXISTS agency_launch_review (
    buyer_id INTEGER PRIMARY KEY REFERENCES buyers(id) ON DELETE CASCADE,
    contact_email TEXT NOT NULL, checks TEXT NOT NULL, verified INTEGER NOT NULL CHECK(verified IN (0,1)),
    evidence TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL
  )`);
  const clear = (where: string) => `UPDATE agency_launch_review SET checks='[]', verified=0, evidence='' WHERE ${where};`;
  const trigger = (name: string, on: string, where: string, when = "") => {
    d.exec(`CREATE TRIGGER IF NOT EXISTS ${name} ${on} ${when ? "WHEN " + when : ""} BEGIN ${clear(where)} END`);
  };
  const changed = (fields: readonly string[]) => fields.map(f => `OLD.${f} IS NOT NEW.${f}`).join(" OR ");
  trigger("launch_review_buyer_edit", "AFTER UPDATE ON buyers", "buyer_id=NEW.id",
    changed(["email", "name", "code_hash", "demo", "revoked_at"]));
  const jsonChanged = setupPaths.map(f => `json_extract(OLD.data,'$.${f}') IS NOT json_extract(NEW.data,'$.${f}')`).join(" OR ");
  trigger("launch_review_setup_edit", "AFTER UPDATE OF data ON setups", "buyer_id=NEW.buyer_id",
    `CASE WHEN json_valid(OLD.data) AND json_valid(NEW.data) THEN (${jsonChanged}) ELSE OLD.data IS NOT NEW.data END`);
  trigger("launch_review_setup_remove", "AFTER DELETE ON setups", "buyer_id=OLD.buyer_id");
  for (const [name, fields] of [
    ["agency_launch_plan", ["domain", "website", "website_state"]],
    ["agency_launch_brand", ["brand"]],
    ["agency_launch_overrides", ["brand", "domain", "website"]],
  ] as const) if (tableExists(name, d)) {
    trigger("launch_review_edit_" + name, "AFTER UPDATE ON " + name, "buyer_id=NEW.buyer_id", changed(fields));
    trigger("launch_review_add_" + name, "AFTER INSERT ON " + name, "buyer_id=NEW.buyer_id");
    trigger("launch_review_remove_" + name, "AFTER DELETE ON " + name, "buyer_id=OLD.buyer_id");
  }
  if (tableExists("twin_portal_setups", d)) {
    trigger("launch_review_add_mapping", "AFTER INSERT ON twin_portal_setups", "buyer_id=NEW.buyer_id");
    trigger("launch_review_edit_mapping", "AFTER UPDATE ON twin_portal_setups", "buyer_id IN (OLD.buyer_id,NEW.buyer_id)",
      changed(["portal_buyer_id", "buyer_id"]));
    trigger("launch_review_remove_mapping", "AFTER DELETE ON twin_portal_setups", "buyer_id=OLD.buyer_id");
    if (tableExists("twin_launch_buyers", d)) {
      const buyers = (row: string) => `buyer_id IN (SELECT buyer_id FROM twin_portal_setups WHERE portal_buyer_id=${row}.id COLLATE NOCASE)`;
      trigger("launch_review_twin_edit", "AFTER UPDATE ON twin_launch_buyers", buyers("NEW"), changed(["brand", "domain", "website"]));
      trigger("launch_review_twin_add", "AFTER INSERT ON twin_launch_buyers", buyers("NEW"));
      trigger("launch_review_twin_remove", "AFTER DELETE ON twin_launch_buyers", buyers("OLD"));
    }
  }
}

export function editLaunchReview(buyerId: number, form: Record<string, string>, actor: string, d = db()) {
  return d.transaction(() => {
    const current = launchReview(buyerId, d);
    if (!current.exists) return { ok: false, status: 404, message: "That agency is unavailable." } as const;
    const buyer = d.query("SELECT demo,revoked_at FROM buyers WHERE id=?").get(buyerId) as Pick<Buyer, "demo" | "revoked_at">;
    if (buyer.demo || buyer.revoked_at) return { ok: false, status: 409, message: "An active buyer is needed." } as const;
    if (form.reviewRevision !== current.revision)
      return { ok: false, status: 409, message: "Launch details changed. Review them before saving again." } as const;
    let contactEmail = current.contactEmail, checks: CheckId[] = current.checks, verified = current.verified;
    if (form.mode === "contact") {
      if (typeof form.contactEmail !== "string") return { ok: false, status: 400, message: "Supply the business email field." } as const;
      contactEmail = normalizeEmail(form.contactEmail || "");
      if (contactEmail && !validPortalEmail(contactEmail)) return { ok: false, status: 400, message: "Enter a single business email address." } as const;
      if (contactEmail === current.contactEmail) return { ok: true } as const;
      checks = []; verified = false;
    } else if (form.mode === "checks") {
      checks = launchChecks.filter(c => form["check-" + c.id] === "1").map(c => c.id);
      verified = form.verified === "1";
      if (current.blocked && (checks.length || verified)) return { ok: false, status: 409, message: current.blocked } as const;
      if (verified && checks.length !== launchChecks.length)
        return { ok: false, status: 400, message: "Complete every launch check before verifying the handover." } as const;
    } else return { ok: false, status: 400, message: "Choose a valid launch review action." } as const;
    tables(d);
    d.query(`INSERT INTO agency_launch_review(buyer_id,contact_email,checks,verified,evidence,updated_by,updated_at)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT(buyer_id) DO UPDATE SET contact_email=excluded.contact_email,checks=excluded.checks,
      verified=excluded.verified,evidence=excluded.evidence,updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
      .run(buyerId, contactEmail, JSON.stringify(checks), Number(verified), hash([evidence(buyerId, d).revision, contactEmail]), actor, now());
    return { ok: true } as const;
  }).immediate();
}

export function launchReviewAdminHtml(buyerId: number, hidden: string): string {
  const r = launchReview(buyerId);
  const action = "/admin/b/" + buyerId + "/launch-review";
  const revision = `<input type="hidden" name="reviewRevision" value="${r.revision}">`;
  const checked = (yes: boolean) => yes ? " checked" : "";
  const disabled = r.blocked ? " disabled" : "";
  return `<section class="card" id="launch-review"><h2>Launch verification</h2>
<p class="hint">Independent operator tests, not proof of system health. Use authorised fixture calls, bookings and accounts.</p>
<form action="${action}" method="post" class="body">${hidden}${revision}<input type="hidden" name="mode" value="contact">
<label class="f" for="contact-email">Business contact email</label><input id="contact-email" name="contactEmail" type="email" maxlength="200" value="${esc(r.contactEmail)}">
<p class="hint">The public business mailbox, separate from the buyer's sign-in email. Changing it resets launch verification.</p>
<button class="btn o" type="submit">Save business contact email</button></form>
<h3>Launch checks · ${r.checks.length} of ${launchChecks.length}</h3>
${r.blocked ? `<p class="hint">${esc(r.blocked)}</p>` : ""}
<form action="${action}" method="post" class="body">${hidden}${revision}<input type="hidden" name="mode" value="checks">
${launchChecks.map(c => `<p><label><input type="checkbox" name="check-${c.id}" value="1"${checked(r.checks.includes(c.id))}${disabled}> <b>${esc(c.title)}</b></label><br><small>${esc(c.detail)}</small></p>`).join("")}
<p><label><input type="checkbox" name="verified" value="1"${checked(r.verified)}${disabled}> <b>Mark business verified and ready</b></label></p>
<p class="hint">Only confirm after independently checking every item. Changing handover identity or installation details resets the checks.</p>
<button class="btn p" type="submit"${disabled}>Save launch verification</button></form></section>`;
}

/** Only the contact field is writable by a buyer; the caller supplies the authenticated buyer ID. */
export function editBuyerContactEmail(buyerId: number, form: URLSearchParams) {
  if (!form.has("contactEmail")) return { ok: false, status: 400, message: "Supply the business email field." } as const;
  return editLaunchReview(buyerId, {
    mode: "contact", reviewRevision: form.get("reviewRevision") || "", contactEmail: form.get("contactEmail") || "",
  }, "buyer");
}

export function buyerLaunchReviewHtml(buyerId: number, hidden: string): string {
  const r = launchReview(buyerId);
  return `<section class="card"><h2>Launch verification</h2>
<form action="/buyer/contact-email" method="post">${hidden}<input type="hidden" name="reviewRevision" value="${r.revision}">
<div class="field"><label for="contact-email">Business contact email</label><input id="contact-email" name="contactEmail" type="email" value="${esc(r.contactEmail)}" maxlength="200">
<p class="hint">This is your public business mailbox, not your sign-in email. Changing it requires your launch team to verify the handover again.</p></div>
<button class="btn ghost" type="submit">Save business contact email</button></form>
<p>${r.verified ? "Launch handover verified by your launch team." : `Your launch team has completed ${r.checks.length} of ${launchChecks.length} handover checks. Final verification is pending.`}</p></section>`;
}
