// Run on the ThinkCentre with node test/stage-one-phone.mjs from download-site.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const listener = createServer();
listener.listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const site = `http://127.0.0.1:${port}`;
const dir = mkdtempSync(join(tmpdir(), "launch-phone-"));
const source = fileURLToPath(new URL("../", import.meta.url));
const env = { PATH: process.env.PATH, DATA_DIR: dir, SITE_URL: site, PORT: String(port), HOST: "127.0.0.1",
  ADMIN_EMAILS: "operator@example.test", SETUP_SECRET_KEY: Buffer.alloc(32, 7).toString("base64"), UNIFIED_LAUNCH_PLANNING: "1" };
let server, browser;
try {
  const link = execFileSync("bun", [join(source, "admin.ts"), "admin-link", env.ADMIN_EMAILS],
    { cwd: dir, env, encoding: "utf8" }).trim().split("\n").at(-1);
  assert.equal(new URL(link).origin, site);
  server = spawn("bun", [join(source, "server.ts")], { cwd: dir, env, stdio: ["ignore", "pipe", "inherit"] });
  const lines = createInterface({ input: server.stdout });
  let ready = false;
  for await (const line of lines) {
    if (line.includes(`data: ${dir}`)) { ready = true; break; }
  }
  assert.ok(ready, "Synthetic installer failed to start");
  browser = await puppeteer.launch({ executablePath: process.env.CHROMIUM_PATH || "/snap/bin/chromium",
    headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  const follow = selector => Promise.all([page.waitForNavigation(), page.click(selector)]);
  async function fits(selector) {
    assert.ok(await page.$eval(selector, element => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth + 1
        && document.documentElement.scrollWidth <= innerWidth + 1;
    }), `Phone layout overflows at ${selector}`);
  }
  await page.goto(link);
  await follow("button[type=submit]");
  await fits("#new-agency");
  for (const [name, value] of Object.entries({ owner: "Fixture Owner", email: "owner@example.test",
    name: "Phone fixture", launchBrand: "Phone brand", launchDomain: "phone.example.test" })) {
    await page.type(`#new-agency [name="${name}"]`, value);
  }
  await follow("#new-agency button[type=submit]");
  await follow('a[href^="/admin/b/"]:not([href$="/email"])');
  await fits(".launch-progress");
  const overview = await page.$eval(".launch-progress", el => el.innerText);
  assert.ok(overview.includes("Phone brand") && overview.includes("Pending"));
  await page.goto(site + "/admin");
  await fits(".launch-next a");
  assert.equal(await page.$eval(".launch-progress", el => el.innerText), overview);
  await follow(".launch-next a");
  assert.ok(await page.$eval("h1", el => el.innerText === "Email them the link"));
  console.log("Phone create, launch progress and invitation preview passed");
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
  }
  rmSync(dir, { recursive: true, force: true });
}
