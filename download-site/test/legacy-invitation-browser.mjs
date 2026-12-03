// ThinkCentre: node test/legacy-invitation-browser.mjs
// A real installer process and Chromium, temporary SQLite only. No mail is sent,
// no provider is connected, and the browser may navigate only to the fixture.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const listener = createServer();
listener.listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const site = `http://127.0.0.1:${port}`;
const dir = mkdtempSync(join(tmpdir(), "legacy-invite-browser-"));
const source = fileURLToPath(new URL("../", import.meta.url));
const env = {
  PATH: process.env.PATH, DATA_DIR: dir, SITE_URL: site, PORT: String(port), HOST: "127.0.0.1",
  SETUP_SECRET_KEY: Buffer.alloc(32, 8).toString("base64"),
  UNIFIED_LAUNCH_PLANNING: "0", UNIFIED_BUYER_PORTAL: "0",
  SITE_SMTP_URL: "smtp://127.0.0.1:1", SITE_MAIL_FROM: "fixture@example.test",
};
const email = "legacy-owner@example.test";
const owner = "Fictional Legacy Owner";
let server, browser;
function database(code, extraEnv = {}) {
  const out = execFileSync("bun", ["-e", `
    import { addBuyer, findBuyer, listBuyers, db } from ${JSON.stringify(join(source, "lib.ts"))};
    import { getSetup } from ${JSON.stringify(join(source, "store.ts"))};
    import { invitePreview } from ${JSON.stringify(join(source, "assist.ts"))};
    ${code}
    db().close();
  `], { cwd: dir, env: { ...env, ...extraEnv }, encoding: "utf8" });
  return JSON.parse(out.trim().split("\n").at(-1));
}
async function stopInstaller() {
  if (server && server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
  }
  server = undefined;
}
async function startInstaller(extraEnv = {}) {
  server = spawn("bun", [join(source, "server.ts")], {
    cwd: dir, env: { ...env, ...extraEnv }, stdio: ["ignore", "inherit", "inherit"],
  });
  for (let i = 0; i < 150; i++) {
    assert.equal(server.exitCode, null, "Synthetic installer exited before readiness");
    try {
      const response = await fetch(site + "/healthz", { signal: AbortSignal.timeout(500) });
      if (response.ok && await response.text() === "ok") return;
    } catch {}
    await delay(100);
  }
  throw new Error("Synthetic installer failed to start");
}
async function openPage() {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setRequestInterception(true);
  page.on("request", request => {
    if (new URL(request.url()).origin === site) void request.continue();
    else void request.abort();
  });
  return { page, context };
}
async function wizard(page, link, oldLink, step, title) {
  const response = await page.goto(link);
  assert.equal(response.status(), 200);
  assert.equal(page.url(), oldLink, "The old private link must resolve to its original setup, not the portal");
  assert.equal(await page.$eval(".card h1", el => el.textContent), title);
  assert.ok(await page.$(".step-" + step));
  assert.equal(await page.$eval(".shell.wiz", el => el.getAttribute("data-status")), new URL(oldLink).pathname + "/status");
  const status = await page.evaluate(async () => {
    const res = await fetch(document.querySelector(".shell.wiz").dataset.status);
    return res.json();
  });
  assert.equal(status.step, step);
  assert.equal(status.phase, "idle");
}
const submit = page => Promise.all([page.waitForNavigation(), page.click('button[form="main"]')]);
try {
  const created = database(`
    const b = addBuyer("Legacy browser fixture", ${JSON.stringify(email)});
    const invite = invitePreview(b);
    console.log(JSON.stringify({ id: b.id, code: b.code, invitation: invite?.link }));
  `);
  const oldLink = site + "/setup/" + created.code;
  const downloadLink = site + "/download/" + created.code;
  assert.equal(created.invitation, oldLink, "Flag-off invitation must be the existing private setup link");
  const readBuyer = extraEnv => database(`
    const b = findBuyer(${JSON.stringify(created.code)});
    console.log(JSON.stringify({ count: listBuyers().length, id: b?.id, code: b?.code,
      invitation: invitePreview(b)?.link, setup: getSetup(b.id), invited: b.invited_at }));
  `, extraEnv);

  browser = await puppeteer.launch({
    executablePath: process.env.CHROMIUM_PATH || "/snap/bin/chromium", headless: true,
    args: ["--no-sandbox", "--disable-background-networking"],
  });
  await startInstaller();
  const before = await openPage();
  await wizard(before.page, oldLink, oldLink, "welcome", "Set up your agency");
  await wizard(before.page, downloadLink, oldLink, "welcome", "Set up your agency");
  await submit(before.page);
  await wizard(before.page, oldLink, oldLink, "brand", "Your details");
  assert.equal(await before.page.$eval("#ownerEmail", el => el.value), email);
  await before.context.close();
  await stopInstaller();

  // Toggle the flag as in a real restart; retain precisely the same database
  // and the exact private URL captured while the old invitation was selected.
  const enabled = { UNIFIED_BUYER_PORTAL: "1" };
  const changed = readBuyer(enabled);
  assert.equal(changed.id, created.id);
  assert.equal(changed.code, created.code);
  assert.equal(changed.count, 1);
  assert.equal(changed.setup.step, "brand");
  assert.match(changed.invitation, new RegExp("^" + site.replace(/[.]/g, "\\.") + "/buyer/invite/" + created.id + "\\.[A-Za-z0-9_-]{43}$"));
  assert.equal(changed.invited, null, "Previewing an invitation must not send mail");
  await startInstaller(enabled);
  const after = await openPage();
  await after.page.goto(changed.invitation);
  assert.equal(await after.page.$eval("h1", el => el.textContent), "Sign in to your buyer portal");
  assert.equal(await after.page.$eval('form[action="/buyer/code"] button', el => el.textContent), "Email me a code");
  await after.context.close(); // no portal cookie or authentication on the legacy-link visit

  const reopened = await openPage();
  await wizard(reopened.page, oldLink, oldLink, "brand", "Your details");
  await wizard(reopened.page, downloadLink, oldLink, "brand", "Your details");
  assert.equal(await reopened.page.$eval("#ownerEmail", el => el.value), email);
  await reopened.page.type("#ownerName", owner);
  await submit(reopened.page);
  await wizard(reopened.page, oldLink, oldLink, "railway", "Connect Railway");
  assert.equal(await reopened.page.$eval('form[action$="/a/railway"]', el => el.getAttribute("action")), "/setup/" + created.code + "/a/railway");
  await reopened.context.close();
  await stopInstaller();

  const saved = readBuyer(enabled);
  assert.equal(saved.id, created.id);
  assert.equal(saved.code, created.code);
  assert.equal(saved.count, 1);
  assert.equal(saved.setup.step, "railway");
  assert.equal(saved.setup.phase, "idle");
  assert.equal(saved.setup.brand.ownerName, owner);
  assert.equal(saved.setup.brand.ownerEmail, email);
  assert.equal(saved.invited, null);
  console.log("Legacy private and /download links resumed the same buyer in a fresh browser after portal invitation enablement; setup changes persisted.");
} finally {
  if (browser) await browser.close();
  await stopInstaller();
  rmSync(dir, { recursive: true, force: true });
}
