// Same-origin JSON delivery for a reviewed public website. Bindings require
// explicit operator deployment configuration; no buyer, query argument,
// cookie, referrer or X-Forwarded-Host can select a different workspace.
import { db, CONFIG } from "./lib";
import { launchRecord } from "./launch-planning";
import { getPublishedSalesOffer } from "./sales-offers";

export const publicOfferPath = "/api/public/chloee-pricing";
// v37 Covefield's existing landing.js fetches "./pricing.json" with credentials
// omitted. Support a website hosted at the root or at its original static path
// so the reviewed bundle can consume the same snapshot without script changes.
const publicOfferPaths = new Set([publicOfferPath, "/pricing.json", "/businesses/covefield/pricing.json"]);
type Binding = { host: string; buyerId: number; codeHash: string };
const hostPattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])$/;
function validHost(host: string) {
  return host.length <= 253 && hostPattern.test(host) && !/(^|\.)(localhost|local|localdomain|internal)$/.test(host);
}

/** Malformed, duplicate or absent configuration disables the endpoint. The
 * row fingerprint is a review pin (not an authentication secret). */
function bindings(): Binding[] {
  try {
    const input: unknown = JSON.parse(process.env.PUBLIC_OFFER_HOST_BINDINGS ?? "[]");
    if (!Array.isArray(input) || input.length > 100) return [];
    const hosts = new Set<string>(), buyers = new Set<number>();
    const rows: Binding[] = [];
    for (const row of input) {
      if (!row || typeof row !== "object" || typeof row.host !== "string" || !validHost(row.host) ||
          !Number.isSafeInteger(row.buyerId) || row.buyerId < 1 ||
          typeof row.codeHash !== "string" || !/^[a-f0-9]{64}$/.test(row.codeHash) ||
          hosts.has(row.host) || buyers.has(row.buyerId)) return [];
      rows.push({ host: row.host, buyerId: row.buyerId, codeHash: row.codeHash });
      hosts.add(row.host); buyers.add(row.buyerId);
    }
    return rows;
  } catch { return []; }
}

function websiteHost(raw: string) {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && !u.search && !u.hash &&
      validHost(u.hostname) ? u.hostname : "";
  } catch { return ""; }
}
const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const notFound = () => new Response('{"error":"Not found"}', { status: 404, headers });

/** Standalone route; call before the private setup-host rewrite. The edge must
 * forward only this path from the reviewed public HTTPS host, preserving Host.
 * A same-origin renderer can fetch it without credentials or CORS. */
export function publicOfferRoute(req: Request, url = new URL(req.url)): Response | null {
  if (!publicOfferPaths.has(url.pathname)) return null;
  if (req.method !== "GET") return new Response('{"error":"Method not allowed"}',
    { status: 405, headers: { ...headers, Allow: "GET" } });
  if (url.search) return notFound();
  const host = req.headers.get("host")?.toLowerCase() ?? "";
  if (!validHost(host) || host !== url.hostname.toLowerCase() || host === new URL(CONFIG.siteUrl).hostname) return notFound();
  const binding = bindings().find(b => b.host === host);
  if (!binding) return notFound();

  try {
    const d = db();
    return d.transaction(() => {
      if (!d.query("SELECT 1 FROM buyers WHERE id=? AND code_hash=? AND revoked_at IS NULL AND demo=0")
        .get(binding.buyerId, Buffer.from(binding.codeHash, "hex"))) return notFound();
      // Setup domains authorize a private wizard, never a public pricing site.
      if (d.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='custom_hosts'").get() &&
          d.query("SELECT 1 FROM custom_hosts WHERE host=? COLLATE NOCASE").get(host)) return notFound();
      const record = launchRecord(binding.buyerId);
      if (record.conflict || !record.owns.website || record.plan.websiteState !== "published" ||
          websiteHost(record.plan.website) !== host) return notFound();
      // Refuse even an unresolved/imported competing assignment. Operator
      // review is required before either agency can control the same website.
      const others = d.query("SELECT id FROM buyers WHERE id<>?").all(binding.buyerId) as { id: number }[];
      if (others.some(({ id }) => websiteHost(launchRecord(id).plan.website) === host)) return notFound();
      if (d.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='twin_launch_buyers'").get()) {
        const suggestions = d.query("SELECT id, website FROM twin_launch_buyers").all() as { id: string; website: string | null }[];
        if (suggestions.some(s => s.id !== record.portalId && websiteHost(s.website ?? "") === host)) return notFound();
      }
      const published = getPublishedSalesOffer(d, binding.buyerId);
      if (!published) return notFound();
      // Match v37's JSON shape. No buyer ID, revision, private draft, login or
      // default fallback data. Sales-offer validation projects these fields only.
      return new Response(JSON.stringify({ packages: published.packages }), { headers });
    }).deferred();
  } catch {
    // Corrupt or conflicting stored publications must never reveal details.
    return notFound();
  }
}
