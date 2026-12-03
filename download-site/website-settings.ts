// Buyer-confirmed public website details, independent of all login/contact
// fields on the private buyer row. Caller must supply the authenticated buyer ID.
import { db, now } from "./lib";
import { esc } from "./pages";
import { portalBuyerEligible, sageBuyerPortalEnabled } from "./buyer-portal-eligibility";
import { launchRecord } from "./launch-planning";
import { staticWebsitePresets } from "./website-template";

export const websiteIndustries = [
  "All businesses", "Childcare centres", "Healthcare clinics", "Trades and home services",
  "Dental practices", "Veterinary clinics", "Professional services", "Beauty and wellness", "Automotive workshops",
] as const;
type Industry = typeof websiteIndustries[number];
type Preset = typeof staticWebsitePresets[number]["id"];
type Fields = { preset: Preset; industry: Industry; email: string; phone: string };
export type WebsiteSettings = Fields & { revision: number; confirmedAt: string | null };
const defaults: WebsiteSettings = { preset: "ava", industry: "All businesses", email: "", phone: "", revision: 0, confirmedAt: null };
const formValue = (form: FormData | URLSearchParams, name: string) => {
  const found = form.getAll(name);
  return found.length === 1 && typeof found[0] === "string" ? found[0] : null;
};
const validPreset = (s: string): s is Preset => staticWebsitePresets.some(p => p.id === s);
const validIndustry = (s: string): s is Industry => websiteIndustries.some(i => i === s);
function publicEmail(value: string): string | null {
  const e = value.trim();
  if (!e) return "";
  // Plain mailbox only, without characters that could become a mailto query,
  // fragment, recipient list or encoded newline in any standalone template.
  if (e.length > 254 || !/^[a-z0-9][a-z0-9._+-]{0,63}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,63}$/i.test(e) ||
      /\.{2}|\.@/.test(e)) return null;
  const split = e.lastIndexOf("@");
  return e.slice(0, split) + e.slice(split).toLowerCase();
}
function publicPhone(value: string): string | null {
  const p = value.trim();
  if (!p) return "";
  if (p.length > 40 || !/^\+?[0-9() .-]+$/.test(p)) return null;
  const digits = p.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 ? (p.startsWith("+") ? "+" : "") + digits : null;
}
function eligible(buyerId: number) {
  if (!Number.isSafeInteger(buyerId) || buyerId < 1 || !sageBuyerPortalEnabled() || !portalBuyerEligible(buyerId) ||
      !db().query("SELECT 1 FROM buyers WHERE id=? AND revoked_at IS NULL AND demo=0").get(buyerId)) return false;
  const { plan, owns, brandNeedsReview } = launchRecord(buyerId);
  return !!owns.brand && !brandNeedsReview && !!plan.brand?.trim();
}
function tableExists() {
  return !!db().query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='agency_website_settings'").get();
}
function table() {
  db().exec(`CREATE TABLE IF NOT EXISTS agency_website_settings (
    buyer_id INTEGER PRIMARY KEY REFERENCES buyers(id) ON DELETE CASCADE,
    preset TEXT NOT NULL, industry TEXT NOT NULL, public_email TEXT NOT NULL, public_phone TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK(revision>0), confirmed_at TEXT NOT NULL
  )`);
}
/** Standalone renderer uses only valid, explicitly confirmed settings. Missing
 * rows produce neutral static defaults without writing to the database. */
export function getWebsiteSettings(buyerId: number): WebsiteSettings {
  if (!tableExists()) return { ...defaults };
  const r = db().query(`SELECT preset, industry, public_email AS email, public_phone AS phone, revision, confirmed_at AS confirmedAt
    FROM agency_website_settings WHERE buyer_id=?`).get(buyerId) as WebsiteSettings | null;
  if (!r) return { ...defaults };
  if (!validPreset(r.preset) || !validIndustry(r.industry) || publicEmail(r.email) !== r.email ||
      publicPhone(r.phone) !== r.phone || !Number.isSafeInteger(r.revision) || r.revision < 1 ||
      !r.confirmedAt || !Number.isFinite(Date.parse(r.confirmedAt))) throw new Error("Website settings need review");
  return r;
}

type Result = { ok: true } | { ok: false; status: 400 | 403 | 409; message: string };
export function saveWebsiteSettings(buyerId: number, form: URLSearchParams | FormData): Result {
  const bad = (message: string): Result => ({ ok: false, status: 400, message });
  const p = formValue(form, "preset"), i = formValue(form, "industry"), e = formValue(form, "publicEmail"), t = formValue(form, "publicPhone");
  const revision = formValue(form, "websiteSettingsRevision");
  if (p === null || !validPreset(p) || i === null || !validIndustry(i) ||
      e === null || t === null || revision === null || !/^(0|[1-9]\d{0,15})$/.test(revision) ||
      !Number.isSafeInteger(Number(revision))) return bad("Select a supported design and industry, and reload the form if it expired.");
  const email = publicEmail(e), phone = publicPhone(t);
  if (email === null || phone === null) return bad("Enter a valid public email address and phone number, or leave them blank.");
  if (formValue(form, "confirmPublic") !== "1") return bad("Confirm these are public website details before saving.");
  return db().transaction((): Result => {
    if (!eligible(buyerId)) return { ok: false, status: 403, message: "Website settings are not available for this buyer." };
    const current = getWebsiteSettings(buyerId);
    if (current.revision !== Number(revision)) return { ok: false, status: 409, message: "Website settings changed. Reload and review the current details." };
    if (current.revision >= Number.MAX_SAFE_INTEGER) return { ok: false, status: 409, message: "Website settings need review before saving." };
    table();
    db().query(`INSERT INTO agency_website_settings(buyer_id,preset,industry,public_email,public_phone,revision,confirmed_at)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT(buyer_id) DO UPDATE SET preset=excluded.preset,industry=excluded.industry,
      public_email=excluded.public_email,public_phone=excluded.public_phone,revision=excluded.revision,confirmed_at=excluded.confirmed_at`)
      .run(buyerId, p, i, email, phone, current.revision + 1, now());
    return { ok: true };
  }).immediate();
}

export function websiteSettingsForm(buyerId: number, csrfToken: string): string | null {
  return db().transaction(() => {
    if (!eligible(buyerId)) return null;
    const fields = getWebsiteSettings(buyerId);
    const option = (value: string, label: string, current: string) =>
      `<option value="${esc(value)}"${value === current ? " selected" : ""}>${esc(label)}</option>`;
    return `<section class="card"><h2>Personalise your generated website</h2>
      <p>Choose the look, audience and public contact details for your downloadable website. These are separate from your sign-in details. Nothing is published online by saving this form.</p>
      <form method="post" action="/buyer/website/settings">
        <input type="hidden" name="t" value="${esc(csrfToken)}"><input type="hidden" name="websiteSettingsRevision" value="${fields.revision}">
        <div class="field"><label for="website-preset">Website design</label><select id="website-preset" name="preset">${staticWebsitePresets.map(p => option(p.id, p.name, fields.preset)).join("")}</select></div>
        <div class="field"><label for="website-industry">Industry</label><select id="website-industry" name="industry">${websiteIndustries.map(i => option(i, i, fields.industry)).join("")}</select></div>
        <div class="field"><label for="website-email">Public business email (optional)</label><input id="website-email" name="publicEmail" type="email" maxlength="254" value="${esc(fields.email)}" autocomplete="off"></div>
        <div class="field"><label for="website-phone">Public business phone (optional)</label><input id="website-phone" name="publicPhone" type="tel" maxlength="40" value="${esc(fields.phone)}" autocomplete="off"></div>
        <p><label><input type="checkbox" name="confirmPublic" value="1" required> I confirm the contact details above are intended for use on my public website. Leave private details blank.</label></p>
        <button class="btn" type="submit">Save website details</button>
      </form>
      <p><a href="/buyer/website/preview">Preview saved design</a> · <a href="/buyer/website/download">Download saved design ZIP</a></p>
    </section>`;
  }).deferred();
}

/** Operator-side target industry. Same list and revision check as the buyer form; the other saved fields are kept as they are. */
export function saveOperatorIndustry(buyerId: number, form: Record<string, string>): Result {
  const i = form.industry ?? "", revision = form.industryRevision ?? "";
  if (!validIndustry(i) || !/^(0|[1-9]\d{0,15})$/.test(revision) || !Number.isSafeInteger(Number(revision)))
    return { ok: false, status: 400, message: "Choose a supported industry, and reload the form if it expired." };
  return db().transaction((): Result => {
    if (!db().query("SELECT 1 FROM buyers WHERE id=? AND revoked_at IS NULL AND demo=0").get(buyerId))
      return { ok: false, status: 403, message: "The industry cannot be set for this agency." };
    let current: WebsiteSettings;
    try { current = getWebsiteSettings(buyerId); } catch { return { ok: false, status: 409, message: "Website settings need review before saving." }; }
    if (current.revision !== Number(revision)) return { ok: false, status: 409, message: "Website settings changed. Reload and review the current details." };
    if (current.revision >= Number.MAX_SAFE_INTEGER) return { ok: false, status: 409, message: "Website settings need review before saving." };
    table();
    db().query(`INSERT INTO agency_website_settings(buyer_id,preset,industry,public_email,public_phone,revision,confirmed_at)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT(buyer_id) DO UPDATE SET industry=excluded.industry,revision=excluded.revision`)
      .run(buyerId, current.preset, i, current.email, current.phone, current.revision + 1, now());
    return { ok: true };
  }).immediate();
}
export function operatorIndustryForm(buyerId: number, csrf: string, action: string): string {
  let s: WebsiteSettings;
  try { s = getWebsiteSettings(buyerId); } catch { return `<p class="hint">Website settings need review before the industry can be changed.</p>`; }
  return `<form method="post" action="${esc(action)}" class="body" id="target-industry">${csrf}
  <input type="hidden" name="industryRevision" value="${s.revision}">
  <label class="f" for="target-industry-select">Target industry</label>
  <select id="target-industry-select" name="industry">${websiteIndustries.map(v => `<option value="${esc(v)}"${v === s.industry ? " selected" : ""}>${esc(v)}</option>`).join("")}</select>
  <div class="nav"><span></span><div class="right"><button class="btn o" type="submit">Save industry</button></div></div></form>`;
}
