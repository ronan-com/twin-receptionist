// Run on the ThinkCentre: bun test/buyer-portal-phone.mjs
// Uses only a temporary SQLite directory, loopback HTTP, and a fixture mailbox.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { startFixtureSmtp } from "./fixture-smtp.ts";

const dir = mkdtempSync(join(tmpdir(), "buyer-portal-phone-"));
let route, browser, database;
const { smtp, mails } = startFixtureSmtp();
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
  if (new URL(req.url).pathname === "/styles.css") return new Response(Bun.file(join(import.meta.dir, "../public/styles.css")));
  return await route(req, "local-browser-fixture") ?? new Response("Not found", { status: 404 });
}});
const site = `http://127.0.0.1:${server.port}`;
try {
  Object.assign(process.env, { DATA_DIR: dir, SITE_URL: site, SITE_SMTP_URL: `smtp://127.0.0.1:${smtp.port}`, SITE_MAIL_FROM: "fixture@example.test", UNIFIED_BUYER_PORTAL: "1", SETUP_SECRET_KEY: Buffer.alloc(32, 9).toString("base64") });
  const lib = await import("../lib.ts");
  database = lib.db();
  route = (await import("../buyer-portal.ts")).buyerPortalRoute;
  const buyer = lib.addBuyer("Harbor browser fixture", "harbor@example.test");
  // A shared owner mailbox needs the invitation to select the intended agency.
  lib.addBuyer("Other fixture", buyer.email);
  browser = await puppeteer.launch({ executablePath: process.env.CHROMIUM_PATH || "/snap/bin/chromium", headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  const submit = () => Promise.all([page.waitForNavigation(), page.click('button[type="submit"]')]);
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  const { invitePreview, sendInvite } = await import("../assist.ts");
  const invitation = invitePreview(buyer);
  assert(invitation?.link.startsWith(site + "/buyer/invite/"));
  const sent = await sendInvite(buyer, "operator@example.test");
  assert(sent.ok && sent.mailed);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, buyer.email);
  const receivedLink = mails[0].data.match(/https?:\/\/[^\s<>"\x27]+\/buyer\/invite\/\d+\.[A-Za-z0-9_-]{43}/)?.[0];
  assert.equal(receivedLink, invitation.link);
  await page.goto(receivedLink);
  assert(await fits());
  await page.type("#email", buyer.email);
  await submit();
  assert(await fits());
  // The buyer form queues mail asynchronously. Wait for the second SMTP delivery.
  const deadline = Date.now() + 10_000;
  while (mails.length < 2 && Date.now() < deadline) await Bun.sleep(25);
  assert.equal(mails.length, 2, "Expected the sign-in code in the loopback mailbox");
  assert.equal(mails[1].to, buyer.email);
  const code = mails[1].data.match(/Your sign-in code is (\d{8})/)?.[1];
  assert(code, "The sign-in email must contain an eight-digit code");
  await page.type("#code", code);
  await submit();
  assert(await fits());
  assert.equal(await page.$eval("h1", el => el.textContent), buyer.name);
  assert.equal(await page.$eval('a[href^="/setup/"]', el => el.getAttribute("href")), `/setup/${buyer.code}`);
  const body = await page.$eval("body", el => el.innerText);
  assert(body.includes("Setup progress"));
  assert(!body.includes("Other fixture"));
  await page.reload();
  assert.equal(await page.$eval("h1", el => el.textContent), buyer.name);
  await Promise.all([page.waitForNavigation(), page.click('form[action="/buyer/logout"] button')]);
  assert.equal(await page.$eval("h1", el => el.textContent), "Sign in to your buyer portal");
  console.log("Phone buyer portal: loopback SMTP invitation and code, launch home, persistent session and sign-out passed");
} finally {
  if (browser) await browser.close();
  server.stop(true);
  smtp.stop(true);
  database?.close();
  rmSync(dir, { recursive: true, force: true });
}
