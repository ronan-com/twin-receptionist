// ThinkCentre: CHROMIUM_PATH=/path/to/chromium bun ./test/launch-resources-browser.mjs
// Real 390px Chromium, disposable SQLite, loopback HTTP and fixture SMTP only.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { startFixtureSmtp } from "./fixture-smtp.ts";

const dir = mkdtempSync(join(tmpdir(), "launch-resources-browser-"));
const { smtp, mails } = startFixtureSmtp();
let database, route, browser;
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
  if (new URL(req.url).pathname === "/styles.css")
    return new Response(Bun.file(join(import.meta.dir, "../public/styles.css")), { headers: { "Content-Type": "text/css" } });
  return await route(req, "browser-resources-fixture") ?? new Response("Not found", { status: 404 });
}});
const site = `http://127.0.0.1:${server.port}`;
try {
  Object.assign(process.env, {
    DATA_DIR: dir, SITE_URL: site, SITE_SMTP_URL: `smtp://127.0.0.1:${smtp.port}`, SITE_MAIL_FROM: "fixture@example.test",
    UNIFIED_BUYER_PORTAL: "1", UNIFIED_LAUNCH_PLANNING: "1", SETUP_SECRET_KEY: Buffer.alloc(32, 11).toString("base64"),
  });
  for (const key of ["ALERT_WEBHOOK_URL", "RESEND_API_KEY", "TRAINING_OUTREACH_URL"]) delete process.env[key];
  const lib = await import("../lib.ts");
  database = lib.db();
  route = (await import("../buyer-portal.ts")).buyerPortalRoute;
  const { saveLaunchPlan } = await import("../launch-planning.ts");
  const { addTrainingVideo } = await import("../training.ts");
  const { readSalesOffer, getPublishedSalesOffer } = await import("../sales-offers.ts");
  const { launchReview } = await import("../launch-review.ts");
  const tickets = await import("../tickets.ts");
  tickets.ticketHooks.notifyNewTicket = async () => {};
  const buyer = lib.addBuyer("Fixture owner", "resources-browser@example.test");
  const other = lib.addBuyer("Unrelated fixture", "other-resources-browser@example.test");
  const brand = "Harbor Voice";
  saveLaunchPlan(buyer.id, { brand, domain: "harbor.example.test", website: "", websiteState: "pending" }, "fixture");
  saveLaunchPlan(other.id, { brand: "Other Brand", domain: "other.example.test", website: "", websiteState: "pending" }, "fixture");
  const video = addTrainingVideo({ title: "Phone training fixture", description: "Synthetic recording link", url: "https://training.example.test/video" });
  assert(video.ok);

  browser = await puppeteer.launch({
    executablePath: process.env.CHROMIUM_PATH || "/snap/bin/chromium",
    headless: true, args: ["--no-sandbox"],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  const approvedEmbed = "https://www.loom.com/embed/9351d9496349412a9f5ee2931ba7c112";
  const approvedShare = approvedEmbed.replace("/embed/", "/share/");
  await page.setRequestInterception(true);
  page.on("request", req => {
    // External training links are deliberately never opened. Block any unexpected external
    // subresources too, including a browser attempting to fetch a template asset.
    let local = false;
    try { local = new URL(req.url()).origin === site; } catch {}
    // A synthetic inert frame prevents Chromium's remote-network error page
    // from affecting hit testing: no live Loom request is made.
    void (local ? req.continue() : req.url() === approvedEmbed
      ? req.respond({ status: 200, contentType: "text/html", body: "<!doctype html><title>Fixture recording</title>" })
      : req.abort()).catch(() => {});
  });
  const follow = async selector => {
    try {
      // Scroll first and confirm the actual hit target before dispatching a
      // real browser click; smooth scrolling can otherwise move the target
      // between Puppeteer's coordinates and the pointer event.
      await page.$eval(selector, el => el.scrollIntoView({ behavior: "instant", block: "center" }));
      await page.waitForFunction(sel => {
        const el = document.querySelector(sel);
        return el && [...el.getClientRects()].some(r =>
          el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)));
      }, { timeout: 5000 }, selector);
      const point = await page.$eval(selector, el => {
        const r = [...el.getClientRects()].find(r =>
          el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)));
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      return await Promise.all([page.waitForNavigation(), page.touchscreen.tap(point.x, point.y)]);
    } catch (error) {
      throw new Error(`Navigation failed for ${selector} at ${new URL(page.url()).pathname}`, { cause: error });
    }
  };
  const body = () => page.$eval("body", el => el.innerText);
  const fits = async label => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "Phone layout overflow: " + label);
  const heading = () => page.$eval("h1", el => el.innerText);
  const back = () => follow('a[href="/buyer"]');
  const change = async (selector, value) => {
    await page.click(selector, { clickCount: 3 });
    await page.keyboard.down("Control");
    await page.keyboard.press("a");
    await page.keyboard.up("Control");
    await page.type(selector, value);
  };

  // Auth is real: the only code is received from the isolated SMTP server.
  for (const path of ["/buyer/training", "/buyer/packages", "/buyer/website", "/buyer/website/preview?preset=ava"]) {
    assert.equal((await page.goto(site + path))?.status(), 403);
  }
  await page.goto(site + "/buyer");
  await page.type("#email", buyer.email);
  await follow('form[action="/buyer/code"] button[type="submit"]');
  const deadline = Date.now() + 10_000;
  while (!mails.length && Date.now() < deadline) await Bun.sleep(25);
  assert.equal(mails.length, 1);
  const code = mails[0].data.match(/Your sign-in code is (\d{8})/)?.[1];
  assert(code);
  await page.type("#code", code);
  await follow('form[action="/buyer/verify"] button[type="submit"]');
  assert.equal(await heading(), brand);
  assert(!(await body()).includes("Other Brand"));
  await fits("home");

  await follow('a[href="/buyer/sales-kit"]');
  assert.equal(await heading(), "Sales toolkit");
  assert.equal(await page.$eval('iframe', el => el.getAttribute("src")), approvedEmbed);
  assert.equal(await page.$eval('a[href*="loom.com/share/"]', el => el.getAttribute("href")), approvedShare);
  assert((await body()).includes("Your first seven days"));
  await fits("sales toolkit");
  // The mobile back link must be a single hit target, not split across two
  // lines with the centre of its bounding rectangle in another element.
  assert.equal(await page.$eval('a[href="/buyer"]', el => el.getClientRects().length), 1);
  assert(await page.$eval('iframe', el => {
    const rect = el.getBoundingClientRect();
    return rect.width > 200 && rect.height >= 230;
  }));
  await back();

  // Shared library is visible only inside the buyer session.
  await follow('a[href="/buyer/training"]');
  assert.equal(await heading(), "Training library");
  assert((await body()).includes("Six short guides"));
  assert.equal(await page.$eval('iframe', el => el.getAttribute("src")), approvedEmbed);
  assert.equal(await page.$eval('a[href*="loom.com/share/"]', el => el.getAttribute("href")), approvedShare);
  await fits("training list");
  await follow(`a[href="/buyer/training/${video.id}"]`);
  assert((await body()).includes("Phone training fixture"));
  assert.equal(await page.$eval('a[href^="https://training.example.test/"]', el => el.getAttribute("href")), "https://training.example.test/video");
  await fits("training watch");
  await back();

  // Save business mailbox separately from sign-in identity.
  await page.type("#contact-email", "public-harbor@example.test");
  await follow('form[action="/buyer/contact-email"] button[type="submit"]');
  assert.equal(launchReview(buyer.id).contactEmail, "public-harbor@example.test");
  assert.equal(lib.findBuyer(buyer.code).email, buyer.email);
  await fits("home after contact save");

  // Package editing creates a private offer, not a change to real billing.
  await follow('a[href="/buyer/packages"]');
  await fits("sales packages");
  await change("#offer-name-0", "Phone special package");
  await change("#offer-price-0", "A$275/month");
  await change("#offer-includes-0", "Phone fixture enquiries");
  await follow('form[action="/buyer/packages"] button[type="submit"]');
  assert(readSalesOffer(database, buyer.id).packages.some(p => p.name === "Phone special package"));
  assert(readSalesOffer(database, other.id).inherited);
  assert.equal(getPublishedSalesOffer(database, buyer.id), null);
  await back();

  await follow('a[href="/buyer/website"]');
  assert.equal(await heading(), "Website designs");
  assert((await body()).includes(brand));
  await fits("website designs");
  await follow('a[href="/buyer/website/preview?preset=ava"]');
  await fits("Ava website preview");
  const unpublished = await body();
  assert(unpublished.includes(brand));
  assert(!unpublished.includes("Other Brand"));
  assert(!unpublished.includes("Phone special package"));
  assert(!unpublished.includes(buyer.email));
  await page.goBack();
  await follow('a[href="/buyer/website/preview?preset=lottie"]');
  assert((await body()).includes("Every call, answered."));
  assert((await body()).includes("From first hello to booked."));
  assert(!(await body()).includes(buyer.email));
  await fits("Lottie standalone website preview");
  await page.goBack();
  await back();

  await follow('a[href="/buyer/packages"]');
  const publishButton = await page.$$('form[action="/buyer/packages"] button[type="submit"]');
  assert.equal(publishButton.length, 2);
  await Promise.all([page.waitForNavigation(), publishButton[1].click()]);
  assert(getPublishedSalesOffer(database, buyer.id).packages.some(p => p.name === "Phone special package"));
  await back();
  await follow('a[href="/buyer/website"]');
  await follow('a[href="/buyer/website/preview?preset=ava"]');
  assert((await body()).includes("Phone special package"));
  await fits("website with published offer");
  await page.goBack();

  // Exercise a real Chromium attachment download. Content is local, standalone and
  // contains the published offer but no private wizard code or buyer identity.
  const protocol = await browser.target().createCDPSession();
  await protocol.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dir });
  await page.click('a[href="/buyer/website/download?preset=ava"]');
  const zipPath = join(dir, "harbor-voice-website.zip");
  const downloadDeadline = Date.now() + 10_000;
  while (!existsSync(zipPath) && Date.now() < downloadDeadline) await Bun.sleep(50);
  assert(existsSync(zipPath), "Chromium did not save website ZIP");
  const zip = readFileSync(zipPath);
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  const entryNameLength = zip.readUInt16LE(26), extraLength = zip.readUInt16LE(28);
  assert.equal(zip.subarray(30, 30 + entryNameLength).toString(), "index.html");
  const entryStart = 30 + entryNameLength + extraLength;
  const doc = zip.subarray(entryStart, entryStart + zip.readUInt32LE(18)).toString();
  assert(doc.includes("Phone special package") && doc.includes(brand));
  assert(!doc.includes(buyer.code) && !doc.includes(buyer.email));
  await protocol.detach();
  await back();

  // Support request/response stays in this authenticated browser and Sage desk.
  await follow('a[href="/buyer/support"]');
  await fits("support form");
  await page.type("#subject", "Phone fixture support");
  await page.type("#message", "Please check the launch.");
  await follow('form[action="/buyer/support"] button[type="submit"]');
  assert.equal(await heading(), "Phone fixture support");
  await fits("support thread");
  const ticketId = Number(new URL(page.url()).pathname.split("/").at(-1));
  assert(tickets.replyToTicket(ticketId, "fixture-operator@example.test", "Fixture reply").ok);
  await page.reload();
  assert((await body()).includes("Fixture reply"));
  await page.type("#message", "Thanks for checking.");
  await follow('form[action$="/reply"] button[type="submit"]');
  assert((await body()).includes("Thanks for checking."));
  assert(tickets.setTicketStatus(ticketId, "closed"));
  await page.reload();
  assert.equal(await page.$('form[action$="/reply"]'), null);
  assert((await body()).includes("This request is closed"));
  await follow('a[href="/buyer/support"]');
  await back();

  await follow('form[action="/buyer/logout"] button');
  assert.equal(await heading(), "Sign in to your buyer portal");
  assert.equal((await page.goto(site + "/buyer/website/download?preset=ava"))?.status(), 403);
  console.log("Phone launch resources: authenticated training, sales toolkit, contact, packages, website preview/ZIP, support replies and sign-out passed");
} finally {
  if (browser) await browser.close();
  server.stop(true);
  smtp.stop(true);
  database?.close();
  rmSync(dir, { recursive: true, force: true });
}
