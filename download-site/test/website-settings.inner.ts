import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "website-settings-"));
Object.assign(process.env, { DATA_DIR: dir, SITE_URL: "https://setup.example.test",
  SETUP_SECRET_KEY: Buffer.alloc(32, 6).toString("base64"),
  UNIFIED_LAUNCH_PLANNING: "1", UNIFIED_BUYER_PORTAL: "1" });
const { db, addBuyer, findBuyer, revokeBuyer } = await import("../lib");
const { addLaunchBuyer, getLaunchPlan } = await import("../launch-planning");
const { websiteSettingsForm, getWebsiteSettings, saveWebsiteSettings } = await import("../website-settings");
const { websitePreview, websiteDownload, websiteDocument } = await import("../website");
afterAll(() => { db().close(); rmSync(dir, { recursive: true, force: true }); });

function fixture(name: string, login: string) {
  return addLaunchBuyer({ name: "Fictional private account", owner: "Fixture owner", email: login, actor: "operator@example.test",
    plan: { brand: name, domain: "custom.example.test", website: "https://custom.example.test/site", websiteState: "published" } })!;
}
const a = fixture("Fictional Bright", "login-and-invitation@example.test"), b = fixture("Other fictional agency", "other-login@example.test");
const form = (revision = "0", overrides: Record<string, string> = {}) => new URLSearchParams({
  preset: "calla", industry: "Childcare centres", publicEmail: "hello@example.test", publicPhone: "+61 2 5550 0000",
  websiteSettingsRevision: revision, confirmPublic: "1", ...overrides,
});
function zipHtml(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), offset = 30 + v.getUint16(26, true);
  return new TextDecoder().decode(bytes.subarray(offset, offset + v.getUint32(18, true)));
}
test("public email, phone, industry and selected design are separately confirmed, and used by preview and ZIP", async () => {
  const original = getLaunchPlan(a.id);
  const empty = websiteSettingsForm(a.id, 'safe"token')!;
  expect(empty).toContain("safe&quot;token");
  expect(empty).not.toContain(a.email);
  expect(getWebsiteSettings(a.id)).toMatchObject({ email: "", phone: "", preset: "ava", revision: 0 });
  expect(saveWebsiteSettings(a.id, form())).toEqual({ ok: true });
  expect(getWebsiteSettings(a.id)).toMatchObject({ email: "hello@example.test", phone: "+61255500000", preset: "calla", industry: "Childcare centres", revision: 1 });
  expect(findBuyer(a.code)?.email).toBe(a.email);
  expect(getLaunchPlan(a.id)).toEqual(original);
  const settings = websiteSettingsForm(a.id, "fixture-csrf")!;
  expect(settings).toContain('value="calla" selected');
  expect(settings).toContain('value="Childcare centres" selected');
  expect(settings).toContain('value="hello@example.test"');
  expect(settings).toContain('value="+61255500000"');
  const html = await websitePreview(a.id)!.text();
  expect(html).toContain("calla-hero");
  expect(html).toContain("centre tours");
  expect(html).toContain('mailto:hello@example.test');
  expect(html).toContain('tel:+61255500000');
  expect(html).not.toContain(a.email);
  expect(html).not.toContain(a.code);
  expect(zipHtml(new Uint8Array(await websiteDownload(a.id)!.arrayBuffer()))).toBe(html);
  expect(websiteDocument(a.id, "ava")).not.toBe(html);
  expect(websiteDocument(a.id, "calla")).toBe(html);
  expect(websiteDocument(b.id)).not.toContain("hello@example.test");
});
test("stale/confused settings, unsafe contact values and unsupported choices do not change public output", () => {
  const before = websiteDocument(a.id);
  expect(saveWebsiteSettings(a.id, form("0"))).toMatchObject({ status: 409 });
  const invalidSettings: Record<string, string>[] = [
    { confirmPublic: "" }, { publicEmail: "example@x.test?subject=surprise" }, { publicEmail: "a%0d@example.test" },
    { publicPhone: "+12xx1234567" }, { preset: "unknown-design" }, { industry: "not an industry" },
  ];
  for (const values of invalidSettings) expect(saveWebsiteSettings(a.id, form("1", values))).toMatchObject({ status: 400 });
  const duplicate = form("1"); duplicate.append("publicEmail", "second@example.test");
  expect(saveWebsiteSettings(a.id, duplicate)).toMatchObject({ status: 400 });
  expect(websiteDocument(a.id)).toBe(before);
  expect(saveWebsiteSettings(b.id, form("0", { buyerId: String(a.id), publicEmail: "other-public@example.test" }))).toEqual({ ok: true });
  expect(websiteDocument(b.id)).toContain("other-public@example.test");
  expect(websiteDocument(a.id)).toBe(before);
});
test("public contact can be removed; private-only, revoked and flag-disabled buyers cannot save settings", () => {
  expect(saveWebsiteSettings(a.id, form("1", { preset: "lottie", publicEmail: "", publicPhone: "" }))).toEqual({ ok: true });
  expect(getWebsiteSettings(a.id)).toMatchObject({ preset: "lottie", email: "", phone: "", revision: 2 });
  expect(websiteSettingsForm(a.id, "fixture-csrf")).toContain('value="lottie" selected');
  expect(websiteDocument(a.id)).toContain("lottie-hero");
  expect(websiteDocument(a.id)).toContain("centre tour");
  expect(websiteDocument(a.id)).not.toContain("hello@example.test");
  expect(websiteDocument(a.id)).not.toContain("tel:+61255500000");
  expect(websiteDocument(a.id)).not.toContain(a.email);
  const privateBuyer = addBuyer("Private only", "private-only@example.test");
  expect(websiteSettingsForm(privateBuyer.id, "csrf")).toBeNull();
  expect(saveWebsiteSettings(privateBuyer.id, form())).toMatchObject({ status: 403 });
  revokeBuyer(b.id);
  expect(websiteSettingsForm(b.id, "csrf")).toBeNull();
  expect(saveWebsiteSettings(b.id, form("1"))).toMatchObject({ status: 403 });
  process.env.UNIFIED_BUYER_PORTAL = "0";
  expect(websiteSettingsForm(a.id, "csrf")).toBeNull();
  expect(saveWebsiteSettings(a.id, form("2"))).toMatchObject({ status: 403 });
});
