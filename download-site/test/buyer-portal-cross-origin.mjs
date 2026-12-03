// Optional real-browser exercise of two distinct HTTPS origins, mapped only to
// loopback by Chromium. The backend handlers and the fixture mailbox are real
// code, while the service-to-service transport stays in-process.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";

export async function crossOriginBrowser({ site, agency, email, portal, agencyRoute, deps, delivered }) {
  const dir = mkdtempSync(join(tmpdir(), "buyer-https-fixture-"));
  let browser, server;
  try {
    const key = join(dir, "key.pem"), cert = join(dir, "cert.pem");
    const hosts = [site, agency].map(origin => new URL(origin).hostname);
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days", "1", "-subj", `/CN=${hosts[0]}`,
      "-addext", `subjectAltName=${hosts.map(host => "DNS:" + host).join(",")}`, "-keyout", key, "-out", cert], { stdio: "ignore" });
    server = Bun.serve({ hostname: "127.0.0.1", port: 0, tls: { key: Bun.file(key), cert: Bun.file(cert) }, async fetch(req) {
      const url = new URL(req.url);
      if (url.origin === site) return await portal(req, "https-browser-fixture", deps) ?? new Response("Not found", { status: 404 });
      if (url.origin === agency) {
        if (url.pathname === "/admin") return new Response("Fixture dashboard");
        if (url.pathname.startsWith("/api/buyer-portal/")) return agencyRoute(req);
      }
      return new Response("Not found", { status: 404 });
    }});
    browser = await puppeteer.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, acceptInsecureCerts: true,
      args: ["--no-sandbox", "--no-proxy-server", "--disable-background-networking", `--host-resolver-rules=${hosts.map(host => `MAP ${host} 127.0.0.1:${server.port}`).join(", ")}`] });
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on("request", request => {
      if ([site, agency].includes(new URL(request.url()).origin)) void request.continue();
      else void request.abort();
    });
    const submit = () => Promise.all([page.waitForNavigation(), page.click('button[type="submit"]')]);
    const before = delivered.length;
    await page.goto(site + "/buyer");
    await page.type("#email", email);
    await submit();
    assert.equal(delivered.length, before + 1);
    await page.type("#code", delivered.at(-1).code);
    await submit();
    assert.equal(new URL(page.url()).origin, site);
    await page.click('form[action="/buyer/dashboard"] button');
    await page.waitForFunction(expected => location.href === expected, { timeout: 15_000 }, agency + "/admin");
    const cookies = await browser.cookies(agency);
    const native = cookies.find(cookie => cookie.name === "twin_sid");
    assert(native, "The cross-origin browser did not receive an agency session");
    assert.equal(native.httpOnly, true);
    assert.equal(native.secure, true);
    console.log("Real HTTPS browser handoff reached the fictional agency dashboard with a secure native session");
    return `${native.name}=${native.value}`;
  } finally {
    if (browser) await browser.close();
    server?.stop(true);
    rmSync(dir, { recursive: true, force: true });
  }
}
