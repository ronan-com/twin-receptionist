export const launchPlanningEnabled = () => process.env.UNIFIED_LAUNCH_PLANNING === "1";
export const BRAND_MAX = 60;
export const brandError = `Enter a single-line brand name of up to ${BRAND_MAX} characters.`;
export const validBrand = (brand: string) => brand.length <= BRAND_MAX && !/[\r\n]/.test(brand);
export const websiteStates = {
  pending: "Pending",
  building: "In build",
  published: "Published",
} as const;
type WebsiteState = keyof typeof websiteStates;
export type LaunchPlan = { domain: string; website: string; websiteState: WebsiteState; brand?: string };

export function parseLaunchPlan(form: Record<string, string>): { ok: true; plan: LaunchPlan } | { ok: false; message: string } {
  const enteredBrand = String(form.launchBrand || "");
  if (!validBrand(enteredBrand)) return { ok: false, message: brandError };
  const brand = enteredBrand.trim();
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
  return { ok: true, plan: { domain, website, websiteState: websiteState as WebsiteState, brand } };
}
