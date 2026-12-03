import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SalesPackage } from "../sales-offers";

const dir = mkdtempSync(join(tmpdir(), "website-public-offer-"));
Object.assign(process.env, { DATA_DIR: dir, SITE_URL: "https://setup.example.test",
  SETUP_SECRET_KEY: Buffer.alloc(32, 6).toString("base64") });
const { db, revokeBuyer } = await import("../lib");
const { addLaunchBuyer, saveLaunchPlan, getLaunchPlan } = await import("../launch-planning");
const { handleSalesOffer, readSalesOffer } = await import("../sales-offers");
const { publicOfferRoute, publicOfferPath } = await import("../public-offer");
const { setHost } = await import("../hosts");
afterAll(() => { db().close(); rmSync(dir, { recursive: true, force: true }); });
const make = (host: string, label: string) => addLaunchBuyer({ name: "Private buyer " + label, owner: "Private owner",
  email: "private-" + label + "@example.test", actor: "operator@example.test",
  plan: { brand: "Test " + label, domain: host, website: "https://" + host, websiteState: "published" } })!;
const a = make("a.example.test", "a"), b = make("b.example.test", "b");
const bound = (buyer: typeof a, host: string) => ({ host, buyerId: buyer.id, codeHash: Buffer.from(buyer.code_hash).toString("hex") });
const bindings = [bound(a, "a.example.test"), bound(b, "b.example.test")];
const config = (rows: unknown = bindings) => { process.env.PUBLIC_OFFER_HOST_BINDINGS = JSON.stringify(rows); };
const req = (host: string, method = "GET", path = publicOfferPath, otherHeaders = {}, urlHost = host) =>
  publicOfferRoute(new Request("https://" + urlHost + path, { method, headers: { host, ...otherHeaders } }));
function save(id: number, name: string) {
  const packages: SalesPackage[] = [{ name, price: "A$123/month", includes: "Fictional public description" }];
  const offer = readSalesOffer(db(), id);
  const fields = new URLSearchParams({ offerAction: "save", revision: String(offer.revision), inherited: offer.inherited ? "1" : "0" });
  for (let i = 0; i < 12; i++)
    for (const f of ["name", "price", "includes"] as const) fields.set(f + "-" + i, packages[i]?.[f] ?? "");
  expect(handleSalesOffer(db(), id, fields).ok).toBe(true);
  return packages;
}
function publish(id: number) {
  const offer = readSalesOffer(db(), id);
  expect(handleSalesOffer(db(), id, new URLSearchParams({ offerAction: "publish", revision: String(offer.revision),
    inherited: "0", websiteRevision: String(offer.websiteRevision) })).ok).toBe(true);
}
test("only explicitly published snapshot for exact reviewed active host; never draft, inherited, or cross-tenant data", async () => {
  config([]);
  const tables = () => db().query("SELECT name FROM sqlite_master").all();
  const before = tables();
  expect(req("a.example.test")?.status).toBe(404);
  config();
  expect(req("a.example.test")?.status).toBe(404); // no publication; no inherited/default fallback
  expect(tables()).toEqual(before);
  const first = save(a.id, "A OLD PUBLIC");
  save(b.id, "B PUBLIC");
  expect(req("a.example.test")?.status).toBe(404); // draft alone is not publish
  publish(a.id);
  publish(b.id);
  save(a.id, "A NEW PRIVATE DRAFT");
  const response = req("a.example.test")!;
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("access-control-allow-origin")).toBeNull();
  expect(await response.json()).toEqual({ packages: first });
  expect(await req("a.example.test", "GET", "/pricing.json")!.json()).toEqual({ packages: first });
  expect(await req("a.example.test", "GET", "/businesses/covefield/pricing.json")!.json()).toEqual({ packages: first });
  expect(req("unknown.example.test", "GET", "/pricing.json")?.status).toBe(404);
  expect(await req("b.example.test")!.json()).toEqual({ packages: [{ name: "B PUBLIC", price: "A$123/month", includes: "Fictional public description" }] });
  expect(req("unknown.example.test")?.status).toBe(404);
  expect(req("setup.example.test", "GET", publicOfferPath, { "x-forwarded-host": "a.example.test" })?.status).toBe(404);
  expect(req("a.example.test", "GET", publicOfferPath, {}, "b.example.test")?.status).toBe(404);
  expect(req("a.example.test", "GET", publicOfferPath + "?buyerId=" + b.id)?.status).toBe(404);
  expect(req("a.example.test", "POST")?.status).toBe(405);
  expect(req("a.example.test", "GET", "/other")).toBeNull();

  config([bound(a, "a.example.test"), bound(b, "a.example.test")]);
  expect(req("a.example.test")?.status).toBe(404);
  config([{ ...bound(a, "a.example.test"), codeHash: "0".repeat(64) }]);
  expect(req("a.example.test")?.status).toBe(404);
  process.env.PUBLIC_OFFER_HOST_BINDINGS = "malformed";
  expect(req("a.example.test")?.status).toBe(404);
  config();

  // The application's actual Bun HTTP listener receives a proxy-preserved Host;
  // this is the internal HTTP hop only, not a live TLS or production Caddy test.
  const listener = Bun.serve({ hostname: "127.0.0.1", port: 0,
    fetch: r => publicOfferRoute(r) ?? new Response(null, { status: 404 }) });
  try {
    const upstream = await fetch("http://127.0.0.1:" + listener.port + publicOfferPath,
      { headers: { Host: "a.example.test", "X-Forwarded-Proto": "https", "X-Forwarded-Host": "a.example.test" } });
    expect(upstream.status).toBe(200);
    expect(await upstream.json()).toEqual({ packages: first });
  } finally { listener.stop(true); }

  const oldB = getLaunchPlan(b.id);
  saveLaunchPlan(b.id, { ...oldB, website: "https://a.example.test" }, "operator");
  expect(req("a.example.test")?.status).toBe(404); // ambiguous plan assignment
  expect(req("b.example.test")?.status).toBe(404); // stale binding
  saveLaunchPlan(b.id, oldB, "operator");

  expect(setHost(b.id, "a.example.test").ok).toBe(true);
  expect(req("a.example.test")?.status).toBe(404); // private host collision
  revokeBuyer(b.id);
  expect(req("b.example.test")?.status).toBe(404);
});
