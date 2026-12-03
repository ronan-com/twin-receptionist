import { strict as assert } from "node:assert";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const data = mkdtempSync(join(tmpdir(), "twin-inline-browser-"));
const port = 52000 + Math.floor(Math.random() * 1000);
const setup = "http://localhost:" + port;
const setupBrowserEntry = process.env.PLAYWRIGHT_ENTRY;
if (!setupBrowserEntry) throw new Error("Set PLAYWRIGHT_ENTRY to the environment's Playwright JS entry.");
const engineName = process.env.BROWSER_ENGINE || "chromium";
const { [engineName]: engine } = await import(setupBrowserEntry);
const browser = await engine.launch({ headless: true });
let installerUrl = "";
const outer = () => Bun.serve({
  port: 0, hostname: "127.0.0.1",
  fetch() {
    return new Response(`<!doctype html><meta name="viewport" content="width=device-width"><h1>Twin buyer portal fixture</h1>
    <iframe title="Your private receptionist setup" src="${installerUrl}" style="display:block;width:100%;border:0;height:620px"
      sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"
      referrerpolicy="no-referrer"></iframe>
    <script>
    const frame=document.querySelector('iframe');
    window.addEventListener('message', function(event) {
      if (event.origin!==${JSON.stringify(setup)} || event.source!==frame.contentWindow || event.data?.type!=='twin-inline-setup:height') return;
      frame.dataset.ready='1'; frame.style.height=event.data.height+'px';
      frame.contentWindow.postMessage({type:'twin-inline-setup:brand',accent:'#145d75'},${JSON.stringify(setup)});
    });
    </script>`, {headers: {"content-type":"text/html"}});
  },
});
const parent = outer(), other = outer();
Object.assign(process.env, {
  MOCK_FAST: "1", DATA_DIR: data, SITE_URL: setup, HOST: "127.0.0.1", PORT: String(port),
  SETUP_SECRET_KEY: Buffer.alloc(32, 41).toString("base64"), TWIN_INLINE_FIXTURE_PARENT: parent.url.origin,
});
const { addBuyer } = await import("../lib");
const buyer = addBuyer("Twin Inline Browser Fixture", "fixture@example.test", true);
installerUrl = setup + "/twin/setup/" + buyer.code;
const child = Bun.spawn([process.execPath, "server.ts"], {
  cwd: join(import.meta.dir, ".."), stdout: "ignore", stderr: "ignore", env: process.env,
});
try {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(setup + "/healthz")).ok) break; } catch {}
    await Bun.sleep(50);
  }
  const page = await browser.newPage({ viewport: { width: 390, height: 820 } });
  await page.goto(parent.url.origin);
  await page.locator('iframe[data-ready="1"]').waitFor({ timeout: 10000 });
  const frame = page.frameLocator("iframe");
  const start = frame.getByRole("button", {name: /^start$/i});
  await start.waitFor({ timeout: 6000 });
  // Prove the frame actually adopted the parent buyer colour and didn't open a second site.
  for (let i = 0; i < 30; i++) {
    if (await frame.locator("body").evaluate((e: { style: { getPropertyValue: (s: string) => string } }) => e.style.getPropertyValue("--twin-inline-accent")) === "#145d75") break;
    await Bun.sleep(30);
  }
  assert.equal(await frame.locator("body").evaluate((e: { style: { getPropertyValue: (s: string) => string } }) => e.style.getPropertyValue("--twin-inline-accent")), "#145d75");
  assert.equal(await frame.locator("body").evaluate(() => {
    const browser = globalThis as { document?: { documentElement: { scrollWidth: number } }; innerWidth?: number };
    return browser.document!.documentElement.scrollWidth > browser.innerWidth! + 1;
  }), false);
  await start.click();
  await frame.getByRole("textbox", { name: /name/i }).first().waitFor({ timeout: 6500 });
  assert.equal(new URL(page.url()).origin, parent.url.origin);
  assert.equal(browser.contexts()[0].pages().length, 1);
  const status = await fetch(installerUrl + "/status").then(r => r.json()) as { step: string };
  assert.equal(status.step, "brand");

  const wrongOrigin = await browser.newPage();
  await wrongOrigin.goto(other.url.origin);
  assert.equal(await wrongOrigin.locator('iframe[data-ready="1"]').count(), 0);
  assert.equal(await wrongOrigin.frameLocator("iframe").getByRole("button", {name: /^start$/i}).count(), 0);
  console.log(engineName + " passed: trusted cross-site frame, mobile layout, matched colour, form navigation and wrong-origin blocking");
} finally {
  await browser.close();
  child.kill();
  parent.stop(true);
  other.stop(true);
}
