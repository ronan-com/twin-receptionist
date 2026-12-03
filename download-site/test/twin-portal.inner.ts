import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const directory = mkdtempSync(join(tmpdir(), "twin-bridge-"));
process.env.DATA_DIR = directory;
process.env.SETUP_SECRET_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.SITE_URL = "https://setup.example.test";
const { db } = await import("../lib");
const { getSetup } = await import("../store");
const { createForPortalBuyer, twinProvision } = await import("../twin-portal");
afterAll(() => { db().close(); rmSync(directory, { recursive: true, force: true }); });

function fixture(id = crypto.randomUUID()) {
  return { portalBuyerId: id, name: "Example Owner", email: "owner@example.test", brandName: "Example Agency" };
}

test("the existing Sage installation is reused for the same verified Twin record", () => {
  const owner = fixture();
  const first = createForPortalBuyer(owner);
  expect(first.setupUrl).toStartWith("https://setup.example.test/setup/");
  expect(createForPortalBuyer(owner)).toEqual(first);
  const row = db().query("SELECT buyer_id FROM twin_portal_setups WHERE portal_buyer_id = ?").get(owner.portalBuyerId) as { buyer_id: number };
  expect(getSetup(row.buyer_id).prefill).toMatchObject({ ownerName: owner.name, ownerEmail: owner.email, agencyName: owner.brandName });
  expect(() => createForPortalBuyer({ ...owner, email: "different@example.test" })).toThrow();
});

test("separate verified Twin records never match by email alone", () => {
  expect(createForPortalBuyer(fixture()).setupUrl).not.toBe(createForPortalBuyer(fixture()).setupUrl);
});

test("revoking the Sage invitation cannot be undone by retrying the bridge", () => {
  const owner = fixture();
  createForPortalBuyer(owner);
  db().query("UPDATE buyers SET revoked_at = ? WHERE id = (SELECT buyer_id FROM twin_portal_setups WHERE portal_buyer_id = ?)").run(new Date().toISOString(), owner.portalBuyerId);
  expect(() => createForPortalBuyer(owner)).toThrow();
});

test("the route accepts a verified one-use claim, not an untrusted buyer identity", async () => {
  const original = globalThis.fetch;
  const owner = fixture();
  let calls = 0;
  globalThis.fetch = Object.assign(async () => {
    calls++;
    return calls === 1 ? Response.json(owner) : Response.json({}, { status: 409 });
  }, { preconnect: original.preconnect });
  const request = (body: object) => new Request("https://setup.example.test/api/twin/provision", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  try {
    expect((await twinProvision(request(owner))).status).toBe(403);
    expect(calls).toBe(0);
    const claim = { ticket: "A".repeat(43) };
    expect((await twinProvision(request(claim))).status).toBe(200);
    expect((await twinProvision(request(claim))).status).toBe(403);
    expect(calls).toBe(2);
  } finally { globalThis.fetch = original; }
});
