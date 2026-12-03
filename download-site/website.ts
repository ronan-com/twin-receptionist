// Personalised, standalone website export. This module never publishes or
// fetches any website. The caller must authorise access to buyerId beforehand.
import { db } from "./lib";
import { launchRecord, launchPlanningEnabled } from "./launch-planning";
import { sageBuyerPortalEnabled } from "./buyer-portal-eligibility";
import { getPublishedSalesOffer, type SalesPackage } from "./sales-offers";
import { websiteHtml, staticWebsitePresets } from "./website-template";
import { getWebsiteSettings } from "./website-settings";
import { esc } from "./pages";

type PublicWebsiteFields = { brand: string; domain: string; existingWebsite: string };
export { staticWebsitePresets };
const enabled = () => launchPlanningEnabled() || sageBuyerPortalEnabled();
const publicDomain = (raw: string) => {
  const s = raw.toLowerCase();
  return s.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(s)
    && !/(^|\.)(localhost|local|localdomain|internal)$/.test(s) ? s : "";
};
const existingUrl = (raw: string) => {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || !publicDomain(u.hostname) || u.username || u.password || u.port || u.search || u.hash || u.href.length > 2048) return "";
    return u.href;
  } catch { return ""; }
};

/** Only a locally assigned launch brand may enter the public export. Imported
 * suggestions and private account details are deliberately not substituted. */
export function websiteFields(buyerId: number): PublicWebsiteFields | null {
  if (!enabled() || !Number.isSafeInteger(buyerId) || buyerId < 1) return null;
  if (!db().query("SELECT 1 FROM buyers WHERE id=? AND revoked_at IS NULL AND demo=0").get(buyerId)) return null;
  const { plan, owns, brandNeedsReview } = launchRecord(buyerId);
  const brand = (plan.brand ?? "").trim();
  if (!owns.brand || brandNeedsReview || !brand || brand.length > 60 || /[\x00-\x1f\x7f]/.test(brand)) return null;
  return {
    brand,
    domain: owns.domain ? publicDomain(plan.domain) : "",
    // For caller's separate existing-website link only; never used as an asset,
    // destination for publishing, or backlink in the generated site.
    existingWebsite: existingUrl(plan.website),
  };
}

function priceSection(packages: SalesPackage[]) {
  if (!packages.length) return "";
  return `<section class="public-pricing" id="pricing" aria-label="Published sales packages"
    style="max-width:1160px;margin:0 auto;padding:48px 5%;color:inherit">
    <h2 style="margin-bottom:18px">Our packages</h2><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,245px),1fr));gap:14px">
    ${packages.map(p => `<article style="border:1px solid #ddd;border-radius:12px;padding:22px;background:#fff;color:#17203c;overflow-wrap:anywhere">
      <h3>${esc(p.name)}</h3><p style="font-size:1.2rem;font-weight:bold;margin:12px 0">${esc(p.price)}</p><p style="white-space:pre-wrap">${esc(p.includes)}</p></article>`).join("")}
    </div></section>`;
}
/** Exact same document feeds preview and download. Only an explicitly published,
 * agency-specific pricing snapshot is projected; changing a draft changes neither. */
export function websiteDocument(buyerId: number, preset?: string): string | null {
  if (preset !== undefined && !staticWebsitePresets.some(p => p.id === preset)) return null;
  return db().transaction(() => {
    const fields = websiteFields(buyerId);
    if (!fields) return null;
    const settings = getWebsiteSettings(buyerId);
    const doc = websiteHtml({
      preset: preset ?? settings.preset, name: fields.brand, domain: fields.domain,
      industry: settings.industry, email: settings.email, phone: settings.phone,
    });
    const prices = priceSection(getPublishedSalesOffer(db(), buyerId)?.packages ?? []);
    const domain = fields.domain && !doc.includes(esc(fields.domain))
      ? `<small style="display:block;padding:12px;text-align:center">${esc(fields.domain)}</small>` : "";
    return doc.replace("</head>", '<meta name="referrer" content="no-referrer"></head>')
      .replace("</main>", () => prices + "</main>")
      .replace("</body>", () => domain + "</body>");
  }).deferred();
}

const headers = {
  "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};
export function websitePreview(buyerId: number, preset?: string): Response | null {
  const html = websiteDocument(buyerId, preset);
  if (!html) return null;
  return new Response(html, { headers: {
    ...headers, "Content-Type": "text/html; charset=utf-8", "X-Frame-Options": "SAMEORIGIN",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox",
  } });
}

/** A one-entry uncompressed ZIP, corresponding to the original downloadable
 * index.html. No filesystem, external paths, subprocesses or binary assets. */
export function websiteZip(html: string): Uint8Array {
  const bytes = new TextEncoder().encode(html), name = new TextEncoder().encode("index.html");
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  const local = 30 + name.length + bytes.length, central = 46 + name.length;
  const out = new Uint8Array(local + central + 22), v = new DataView(out.buffer);
  const u16 = (at: number, n: number) => v.setUint16(at, n, true);
  const u32 = (at: number, n: number) => v.setUint32(at, n, true);
  u32(0, 0x04034b50); u16(4, 20); u16(6, 0x800); u16(12, 0x21);
  u32(14, crc); u32(18, bytes.length); u32(22, bytes.length); u16(26, name.length);
  out.set(name, 30); out.set(bytes, 30 + name.length);
  u32(local, 0x02014b50); u16(local + 4, 20); u16(local + 6, 20);
  u16(local + 8, 0x800); u16(local + 14, 0x21); u32(local + 16, crc);
  u32(local + 20, bytes.length); u32(local + 24, bytes.length); u16(local + 28, name.length);
  out.set(name, local + 46);
  u32(local + central, 0x06054b50); u16(local + central + 8, 1); u16(local + central + 10, 1);
  u32(local + central + 12, central); u32(local + central + 16, local);
  return out;
}

export function websiteDownload(buyerId: number, preset?: string): Response | null {
  return db().transaction(() => {
    const fields = websiteFields(buyerId);
    if (!fields) return null;
    const html = websiteDocument(buyerId, preset);
    if (!html) return null;
    const name = fields.brand.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "ai-business";
    const data = websiteZip(html);
    return new Response(Buffer.from(data), { headers: {
      ...headers, "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${name}-website.zip"`,
      "Content-Length": String(data.byteLength),
    } });
  }).deferred();
}
