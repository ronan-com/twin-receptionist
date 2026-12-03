// Loaded after each isolated test process configures its fake site and SQLite directory.
import { buyerPortalRoute } from "../buyer-portal";
import { lacksPortalCapability } from "../buyer-portal-probe";

export const site = "https://setup.example.test";
export type Deps = NonNullable<Parameters<typeof buyerPortalRoute>[2]>;
export const delivered: { email: string; code: string }[] = [];
export const deps: Deps = {
  sendCode: async (email, code) => { delivered.push({ email, code }); },
  probe: async () => { throw new Error("No network in this fixture"); },
};
let nextBrowser = 0;
export function browser(ip = "fixture-" + ++nextBrowser) {
  const cookies = new Map<string, string>();
  async function visit(path: string, form?: Record<string, string>, origin = site, overrides: Deps = {}) {
    const url = new URL(path, site);
    const headers = new Headers({ host: url.host, cookie: [...cookies].map(([k, v]) => k + "=" + v).join("; ") });
    if (form) {
      headers.set("origin", origin);
      headers.set("content-type", "application/x-www-form-urlencoded");
    }
    const req = new Request(url.toString(), { method: form ? "POST" : "GET", headers, body: form && new URLSearchParams(form) });
    const res = await buyerPortalRoute(req, ip, { ...deps, ...overrides });
    if (!res) throw new Error("Portal route was not mounted");
    for (const cookie of res.headers.getSetCookie()) {
      const pair = cookie.split(";")[0], eq = pair.indexOf("=");
      cookies.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    return { res, html: await res.text(), location: res.headers.get("location") };
  }
  return { visit, cookies };
}
export const csrf = (html: string) => {
  const match = /name="t" value="([^"]+)"/.exec(html);
  if (!match) throw new Error("Missing form token");
  return match[1];
};
export async function requestCode(client: ReturnType<typeof browser>, email: string) {
  const { html } = await client.visit("/buyer");
  return client.visit("/buyer/code", { t: csrf(html), email });
}

// The two simulated services share a process. Change the flag only inside the
// selected handler call so the other service keeps its own enabled configuration.
async function withPortalDisabled<T>(handle: () => Promise<T>) {
  const previous = process.env.UNIFIED_BUYER_PORTAL;
  delete process.env.UNIFIED_BUYER_PORTAL;
  try { return await handle(); }
  finally {
    if (previous === undefined) delete process.env.UNIFIED_BUYER_PORTAL;
    else process.env.UNIFIED_BUYER_PORTAL = previous;
  }
}

// Drives both real HTTP handlers in the disposable PostgreSQL fixture. Both TLS origins
// and the mailbox use in-process transports. The returned cookie belongs to the agency.
export async function integratedOwnerSignIn(
  email: string, agency: string, agencyRoute: (request: Request, backchannel?: typeof fetch) => Promise<Response>,
): Promise<string> {
  const { expect } = await import("bun:test");
  const { addBuyer, db } = await import("../lib");
  const { updateSetup } = await import("../store");
  const { newSyncToken } = await import("../sync");
  try {
    const b = addBuyer("Integration agency", email);
    const keys = newSyncToken(b.id);
    process.env.SUPPORT_CALL_TOKEN = keys.callToken;
    process.env.SUPPORT_SYNC_TOKEN = keys.token;
    updateSetup(b.id, s => { s.phase = "done"; s.step = "done"; s.resultUrl = agency; });
    const buyer = browser();
    const verification = await requestCode(buyer, email);
    const code = delivered.findLast(m => m.email === email.trim().toLowerCase())?.code;
    if (!code) throw new Error("No code delivered to the fixture mailbox");
    expect((await buyer.visit("/buyer/verify", { t: csrf(verification.html), code })).location).toBe("/buyer");
    const home = await buyer.visit("/buyer");
    expect(home.html).toContain(b.name);
    const probe = (agencyEnabled: boolean): NonNullable<Deps["probe"]> => async (origin, nonce) => {
        expect(origin).toBe(agency);
        const capability = () => agencyRoute(new Request(origin + "/api/buyer-portal/capability?nonce=" + nonce));
        const response = agencyEnabled ? await capability() : await withPortalDisabled(capability);
        if (lacksPortalCapability(response.status, response.headers.get("content-type")?.split(";")[0])) return null;
        expect(response.status).toBe(200);
        return (await response.json() as { proof: string }).proof;
    };
    const dashboard = (agencyEnabled: boolean) => buyer.visit("/buyer/dashboard", { t: csrf(home.html) }, site, { probe: probe(agencyEnabled) });
    expect((await dashboard(false)).location).toBe(agency + "/login");

    const backchannel = (sageEnabled: boolean): typeof fetch => Object.assign(async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const req = typeof input === "string" ? new Request(input, init) : input instanceof URL ? new Request(input.href, init) : new Request(input, init);
      expect(req.url).toBe(site + "/buyer/redeem");
      expect(req.headers.get("authorization")).toBe("Bearer " + keys.token);
      const redeem = () => buyerPortalRoute(req, "agency", deps);
      if (!sageEnabled) {
        expect(await withPortalDisabled(redeem)).toBeNull();
        return new Response(null, { status: 404 });
      }
      const res = await redeem();
      if (!res) throw new Error("Sage did not handle redemption");
      return res;
    }, { preconnect: fetch.preconnect });

    async function startHandoff() {
      const clicked = await dashboard(true);
      expect(clicked.location).toBe(agency + "/api/buyer-portal/start");
      const started = await agencyRoute(new Request(clicked.location!));
      const verifier = started.headers.getSetCookie()[0].split(";")[0];
      const authorize = new URL(started.headers.get("location")!);
      expect(authorize.origin).toBe(site);
      expect(authorize.pathname).toBe("/buyer/authorize");
      const issued = await buyer.visit(authorize.href);
      const callback = new URL(issued.location!);
      expect(callback.origin + callback.pathname + callback.search).toBe(agency + "/api/buyer-portal/return");
      const ticket = callback.hash.slice(1);
      callback.hash = "";
      const relay = await agencyRoute(new Request(callback.href, { headers: { cookie: verifier } }));
      expect(await relay.text()).toContain('action="/api/buyer-portal/return"');
      return (sageEnabled: boolean) => agencyRoute(new Request(callback.href, {
        method: "POST", headers: { origin: agency, cookie: verifier, "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ ticket }),
      }), backchannel(sageEnabled));
    }
    const interrupted = await startHandoff();
    const refused = await interrupted(false);
    expect(refused.status).toBe(403);
    expect(refused.headers.getSetCookie().some(c => c.startsWith("twin_sid="))).toBe(false);
    const submit = await startHandoff();
    const opened = await submit(true);
    expect(opened.headers.get("location")).toBe("/admin");
    expect((await submit(true)).status).toBe(403);
    const cookie = opened.headers.getSetCookie().find(c => c.startsWith("twin_sid="));
    if (!cookie) throw new Error("No native owner session was issued");
    if (process.env.RUN_BUYER_HTTPS_BROWSER === "1") {
      const modulePath = "./buyer-portal-cross-origin.mjs";
      const { crossOriginBrowser } = await import(modulePath);
      return await crossOriginBrowser({ site, agency, email, portal: buyerPortalRoute,
        agencyRoute: (req: Request) => agencyRoute(req, backchannel(true)),
        deps: { ...deps, probe: probe(true) }, delivered });
    }
    return cookie.split(";")[0];
  } finally { db().close(); }
}
