import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const data = mkdtempSync(join(tmpdir(), "twin-inline-check-"));
const parent = "http://127.0.0.1:52165";
const port = 50000 + Math.floor(Math.random() * 2000);
const setup = `http://localhost:${port}`;
Object.assign(process.env, {
  MOCK_FAST: "1", DATA_DIR: data, SITE_URL: setup, HOST: "127.0.0.1", PORT: String(port),
  SETUP_SECRET_KEY: Buffer.alloc(32, 21).toString("base64"), TWIN_INLINE_FIXTURE_PARENT: parent,
});
const { addBuyer } = await import("../lib");
const { newTwinFormSession, verifyTwinForm } = await import("../twin-inline-setup");
const { csrfToken } = await import("../store");
const buyer = addBuyer("Twin Inline Fixture", "fixture@example.test", true);
const code = buyer.code;
let server: ReturnType<typeof Bun.spawn> | undefined;
beforeAll(async () => {
  server = Bun.spawn([process.execPath, "server.ts"], {
    cwd: join(import.meta.dir, ".."), stdout: "ignore", stderr: "ignore",
    env: process.env,
  });
  for (let i = 0; i < 70; i++) {
    try { if ((await fetch(setup + "/healthz")).ok) return; } catch {}
    await Bun.sleep(50);
  }
  throw new Error("Fixture server did not start");
});
afterAll(() => { server?.kill(); });
const standalone = "/setup/" + code;
const inline = "/twin" + standalone;
const get = (p: string, headers?: Record<string, string>) => fetch(setup + p, { headers, redirect: "manual" });

test("only the isolated setup HTML may be framed by Twin; original routes stay protected", async () => {
  const a = await get(standalone);
  expect(a.headers.get("x-frame-options")).toBe("DENY");
  expect(a.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(a.headers.get("set-cookie")).toContain("SameSite=Lax");
  expect(await a.text()).not.toContain("twin-setup.css");
  const b = await get(inline);
  expect(b.status).toBe(200);
  expect(b.headers.get("x-frame-options")).toBeNull();
  expect(b.headers.get("content-security-policy")).toContain("frame-ancestors " + parent);
  expect(b.headers.get("content-security-policy")).toContain("form-action 'self'");
  expect(b.headers.get("referrer-policy")).toBe("same-origin");
  const html = await b.text();
  expect(html).toContain("/twin-setup.css");
  expect(html).toContain(inline + "/a/start");
  expect(html).toContain(inline + "/status");
  expect(html).not.toContain(`action="${standalone}/a/`);
  for (const p of ["/admin", "/twin/admin", "/twin" + standalone + "/source", "/twin" + standalone + "/oauth/railway"]) {
    expect((await get(p)).headers.get("x-frame-options")).toBe("DENY");
  }
});

test("embedded mutations work without third-party cookies and retain same-origin and scoped CSRF", async () => {
  const page = await get(inline);
  expect(page.headers.get("set-cookie")).toBeNull();
  const html = await page.text();
  const t = html.match(/name="t" value="([^"]+)"/)?.[1];
  expect(t).toBeTruthy();
  const submit = (origin: string, token: string) => fetch(setup + inline + "/a/start", {
    method: "POST", redirect: "manual", headers: { origin },
    body: new URLSearchParams({ t: token }),
  });
  expect((await submit(parent, t!)).status).toBe(403);
  expect((await submit(setup, "wrong")).status).toBe(403);
  expect((await submit(setup, t!.slice(t!.lastIndexOf(".") + 1))).status).toBe(403);
  const past = newTwinFormSession(Date.now() - 7200_000);
  expect((await submit(setup, past + "." + csrfToken(past, code))).status).toBe(403);
  expect(verifyTwinForm("Different-test-code", t!)).toBeNull();
  const ok = await submit(setup, t!);
  expect(ok.status).toBe(303);
  expect(ok.headers.get("location")).toStartWith(inline);
  expect(await (await get(inline + "/status")).json()).toMatchObject({ step: "brand" });
  expect(await (await get(standalone + "/status")).json()).toMatchObject({ step: "brand" });
});
