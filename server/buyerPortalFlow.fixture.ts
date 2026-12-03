import { expect } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sessionFrom } from "./accounts";
import { buyerPortalRoute } from "./buyerPortal";

// The parent test owns a fresh PostgreSQL database. Load the installer fixture only
// after giving it a fresh SQLite directory; each service has its own TypeScript project.
export async function verifyPortalJourney(email: string, ownerUserId: string, ownerOrgId: string) {
  const dir = mkdtempSync(join(tmpdir(), "agency-buyer-journey-"));
  const settings = {
    DATA_DIR: dir, SETUP_SECRET_KEY: Buffer.alloc(32, 2).toString("base64"),
    UNIFIED_BUYER_PORTAL: "1", SINGLE_AGENCY: "1", SITE_URL: "https://setup.example.test",
    PUBLIC_URL: "https://agency.example.test", SUPPORT_SYNC_URL: "https://setup.example.test/api/sync",
    SUPPORT_CALL_TOKEN: "", SUPPORT_SYNC_TOKEN: "",
  };
  const previous = Object.entries(settings).map(([key]) => [key, process.env[key]] as const);
  try {
    Object.assign(process.env, settings);
    const fixture = "../download-site/test/buyer-portal-browser.ts";
    const { integratedOwnerSignIn } = await import(fixture) as {
      integratedOwnerSignIn(email: string, agency: string, route: typeof buyerPortalRoute): Promise<string>
    };
    const cookie = await integratedOwnerSignIn(email, settings.PUBLIC_URL, buyerPortalRoute);
    const session = await sessionFrom(new Request(settings.PUBLIC_URL + "/api/session", { headers: { cookie } }));
    expect(session?.user.id).toBe(ownerUserId);
    expect(session?.org?.id).toBe(ownerOrgId);
    expect(session?.role).toBe("owner");
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  }
}
