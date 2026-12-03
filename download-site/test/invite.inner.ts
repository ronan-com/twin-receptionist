// The checks for invite.test.ts: the admin's Add agency form and agency page, driven through adminRoute, with a tiny fake
// SMTP server standing in for the site's mail sender (SITE_SMTP_URL).
import { startFixtureSmtp } from "./fixture-smtp";
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const dir = mkdtempSync(join(tmpdir(), "invite-test-"));
const ADMIN = "boss@example.com";

const { smtp, mails } = startFixtureSmtp();

// Most cases below exercise the original installer invitations. The portal case opts in for one buyer.
delete process.env.UNIFIED_BUYER_PORTAL;
process.env.DATA_DIR = dir;
process.env.SETUP_SECRET_KEY = Buffer.alloc(32, 5).toString("base64");
process.env.SITE_URL = "http://localhost:4500";
process.env.MOCK_RAILWAY = "1";
process.env.MOCK_TELNYX = "1";
process.env.ADMIN_EMAILS = ADMIN;
process.env.PRODUCT_NAME = "Zorbo";
process.env.SELLER_NAME = "Zorbo AI";
process.env.SITE_SMTP_URL = `smtp://127.0.0.1:${smtp.port}`;
process.env.SITE_MAIL_FROM = "setup@example.com";
for (const k of ["SUPPORT_EMAIL", "DEMO_APP_URL", "OPENROUTER_API_KEY"]) delete process.env[k];

const { db, findBuyer } = await import("../lib");
const { adminRoute, newAdminLink } = await import("../admin-web");
const A = await import("../assist");
const { STEPS, getSetup, updateSetup } = await import("../store");
const { wizardPage, startShell } = await import("../wizard");
const { inactivePage } = await import("../genericlink");
const { systemPrompt } = await import("../chat");
const sync = await import("../sync");

afterAll(() => smtp.stop(true));

// ---- driving the admin like a browser ----
const ctx = {
  ip: "203.0.113.9",
  sameOrigin: () => true,
  readForm: async (r: Request) => Object.fromEntries(new URLSearchParams(await r.text())) as Record<string, string>,
  html: (body: string, status = 200, extra: Record<string, string> = {}) => new Response(body, { status, headers: { "Content-Type": "text/html", ...extra } }),
  redirect: (to: string, extra: Record<string, string> = {}) => new Response(null, { status: 303, headers: { Location: to, ...extra } }),
};
let cookie = "";
async function call(method: "GET" | "POST", path: string, form: Record<string, string> = {}) {
  const u = new URL(path, "http://localhost:4500");
  const req = new Request(u.toString(), { method, headers: { cookie, "content-type": "application/x-www-form-urlencoded" }, body: method === "POST" ? new URLSearchParams(form).toString() : undefined });
  const res = await adminRoute(req, u, ctx);
  return { res, body: await res.text(), loc: res.headers.get("location") || "" };
}
const tok = (html: string) => html.match(/name="t" value="([^"]+)"/)![1];
const buyerByEmail = (email: string) => db().query("SELECT * FROM buyers WHERE email = ?").get(email) as any;
async function adminPage() { return (await call("GET", "/admin")).body; }

test("sign in (one-time link)", async () => {
  const link = newAdminLink(ADMIN);
  const r = await call("POST", new URL(link).pathname);
  cookie = (r.res.headers.get("set-cookie") || "").split(";")[0];
  expect(cookie).toMatch(/^as=/);
  expect(await adminPage()).toContain("New agency");
});

describe("generic setup site: no product name anywhere", () => {
  test("Add agency: no Style select, 'Email them now' is off, no onboarding links panel", async () => {
    const html = await adminPage();
    expect(html).not.toContain('name="style"');
    expect(html).not.toMatch(/branded/i);
    expect(html).toContain("AI Agency Admin");
    expect(html).not.toMatch(/Zorbo/i);
    // New agency: just three fields (person's name, email, agency name); emailing is a choice made afterwards, with a preview.
    expect(html).toContain('name="owner"');
    expect(html).toContain('name="email"');
    expect(html).toContain('name="name"');
    expect(html).not.toContain('name="welcome"');
    // No onboarding links panel on the dashboard: agencies are invited one by one with Add an agency.
    expect(html).not.toContain(`id="onboarding-link"`);
  });

  test("Add agency with the defaults: generic style, and nobody is emailed (even with site email set up)", async () => {
    const before = mails.length;
    const r = await call("POST", "/admin/buyers", { t: tok(await adminPage()), name: "Ann Agency", email: "ann@example.com" });
    expect(r.res.status).toBe(200);
    expect(r.body).toContain("Nobody has been emailed yet");
    const b = buyerByEmail("ann@example.com");
    expect(b.style).toBe("neutral");
    expect(b.invited_at).toBeNull();
    expect(mails.length).toBe(before);
  });

  test("a posted style=branded is ignored, and a stored 'branded' buyer renders generic", async () => {
    await call("POST", "/admin/buyers", { t: tok(await adminPage()), name: "Ben Old", email: "ben@example.com", style: "branded" });
    const b = buyerByEmail("ben@example.com");
    expect(b.style).toBe("neutral");
    db().query("UPDATE buyers SET style = 'branded' WHERE id = ?").run(b.id);
    const old = findBuyer(buyerByEmail("ben@example.com").code)!;
    const html = wizardPage(old, getSetup(old.id), old.code, "sid-x", "welcome");
    expect(html).not.toMatch(/Zorbo/i);
    const page = (await call("GET", `/admin/b/${b.id}`)).body;
    expect(page).not.toMatch(/Zorbo|branded/i);
    expect((await call("POST", `/admin/b/${b.id}/style`, { t: tok(page), style: "branded" })).res.status).not.toBe(302);
  });

  test("the wizard, every step, shows no product name (title, header, footer); the /guide link stays", async () => {
    const n = findBuyer(buyerByEmail("ann@example.com").code)!;
    for (const view of STEPS) {
      const html = wizardPage(n, getSetup(n.id), n.code, "sid-x", view);
      expect(html).not.toMatch(/Zorbo/i);
    }
    expect(await A.fillStep(n, ADMIN, "brand", { productName: "Acme Voice", ownerEmail: "owner@acme.test", logo: "", removeLogo: "", colour: "" })).toMatchObject({ ok: true });
    for (const view of STEPS) expect(wizardPage(n, getSetup(n.id), n.code, "sid-x", view)).not.toMatch(/Zorbo/i);
  });

  test("the help chat's instructions, the start pages and the link-off page name no product", () => {
    const n = findBuyer(buyerByEmail("ann@example.com").code)!;
    expect(systemPrompt({ buyer: n, setup: getSetup(n.id), view: "brand" })).not.toMatch(/Zorbo/i);
    expect(startShell("neutral", "Start", "<p>x</p>")).not.toMatch(/Zorbo/i);
    expect(inactivePage("neutral")).not.toMatch(/Zorbo/i);
  });

  test("New agency: owner details pre-fill their account step; 'Email them the link' previews first, then sends one short email with no contact lines", async () => {
    const before = mails.length;
    const r = await call("POST", "/admin/buyers", { t: tok(await adminPage()), owner: "Wendy Welcome", name: "Welcome Voice", email: "wendy@example.com" });
    expect(r.body).toContain("Email them the link");
    expect(r.body).toContain("Copy");
    expect(mails.length).toBe(before); // making the agency emails nobody
    const w = buyerByEmail("wendy@example.com");
    expect(w.name).toBe("Welcome Voice");
    expect(getSetup(w.id).prefill).toEqual({ ownerName: "Wendy Welcome", ownerEmail: "wendy@example.com", agencyName: "Welcome Voice" });
    // Only the owner account details are editable by the buyer.
    const brandHtml = wizardPage(w, getSetup(w.id), w.code, "sid-w", "brand");
    expect(brandHtml).toContain('name="ownerName" maxlength="80" required autocomplete="name" value="Wendy Welcome"');
    expect(brandHtml).toContain('value="wendy@example.com"');
    expect(brandHtml).not.toContain('name="productName"');
    // The preview shows the exact email; nothing is sent by looking.
    const pv = (await call("GET", `/admin/b/${w.id}/email`)).body;
    expect(pv).toContain("Hi Wendy,");
    expect(pv).toContain("Welcome Voice is ready to set up");
    expect(pv).toContain(`/setup/${w.code}`);
    for (const need of ["Railway", "OpenRouter", "Telnyx", "Vapi"]) expect(pv).toContain(need);
    expect(pv).not.toMatch(/Questions|talk to a person|contact us|support@/i);
    expect(mails.length).toBe(before);
    const sent = await call("POST", `/admin/b/${w.id}/assist/invite`, { t: tok(pv) });
    expect(sent.res.status).toBe(303);
    expect(mails.length).toBe(before + 1);
    const m = mails[mails.length - 1];
    expect(m.to).toBe("wendy@example.com");
    expect(m.data).toContain("Hi Wendy,");
    expect(m.data).not.toMatch(/Zorbo|Questions|talk to a person/i);
    expect(buyerByEmail("wendy@example.com").invited_at).toBeTruthy();
  });
});

describe("Invite them", () => {
  test("not installed: the card offers their setup link, lists what we did and what's left, and the list says Not invited yet", async () => {
    const b = buyerByEmail("ann@example.com");
    const page = (await call("GET", `/admin/b/${b.id}?tab=setup`)).body;
    const card = page.slice(page.indexOf('id="invite"'));
    expect(card).toContain("Send their setup link");
    expect(card).toContain("Not invited yet");
    expect(card).toContain(`Send invite email to ann@example.com`);
    expect(card).toContain(`/setup/${b.code}`);
    expect(card).toMatch(/Done by us<\/span><b>Brand<\/b>/);
    expect(card).toMatch(/Left for them<\/span><b>[^<]*Phones \(Telnyx, or Vapi \+ Twilio\)[^<]*Install<\/b>/);
    expect(card).not.toContain("Send their dashboard login");
    const list = await adminPage();
    expect(list).toMatch(/Ann Agency[\s\S]*?Not invited yet/);
  });

  test("Send invite email: the setup link goes to them (no product name) and invited-at is recorded and shown", async () => {
    const b = buyerByEmail("ann@example.com");
    const before = mails.length;
    const page = (await call("GET", `/admin/b/${b.id}?tab=setup`)).body;
    const r = await call("POST", `/admin/b/${b.id}/assist/invite`, { t: tok(page) });
    expect(r.loc).toBe(`/admin/b/${b.id}?tab=setup#invite`);
    expect(mails.length).toBe(before + 1);
    const m = mails[mails.length - 1];
    expect(m.to).toBe("ann@example.com");
    expect(m.data).toContain(`/setup/${b.code}`);
    expect(m.data).toContain("Brand");
    expect(m.data).not.toMatch(/Zorbo/i);
    const after = buyerByEmail("ann@example.com");
    expect(after.invited_at).toBeTruthy();
    const again = (await call("GET", `/admin/b/${b.id}?tab=setup`)).body;
    expect(again).toContain("Invite emailed to ann@example.com: their setup link.");
    expect(again.slice(again.indexOf('id="invite"'))).toContain("Invited ");
    expect(await adminPage()).toMatch(/Ann Agency[\s\S]*?Invited \d{4}-\d\d-\d\d/);
    expect(sync.supportLog(b.id, 20).some((l) => l.action === "invite: setup link" && /emailed to ann@example.com/.test(l.note))).toBe(true);
  });

  test("installed: the card offers their dashboard login to the owner email, and sending it emails the owner their login", async () => {
    const b = findBuyer(buyerByEmail("ben@example.com").code)!;
    updateSetup(b.id, (s) => { s.phase = "done"; s.step = "done"; s.brand = { productName: "Ben Voice", ownerEmail: "owner@ben.test", ownPhoneAccount: false }; s.resultUrl = "https://app.ben.test"; s.extrasDone = true; });
    sync.newSyncToken(b.id);
    const page = (await call("GET", `/admin/b/${b.id}?tab=setup`)).body;
    const card = page.slice(page.indexOf('id="invite"'));
    expect(card).toContain("Send their dashboard login");
    expect(card).toContain("Send invite email to owner@ben.test");
    expect(card).toContain("https://app.ben.test");
    expect(card).not.toContain("Send their setup link");
    const before = mails.length;
    const r = await A.sendInvite(b, ADMIN, (async () => new Response(JSON.stringify({ ok: true, url: `https://app.ben.test/reset/${"B".repeat(43)}`, expiresInMinutes: 15 }), { status: 200 })) as any);
    expect(r).toMatchObject({ ok: true, kind: "dashboard", to: "owner@ben.test", mailed: true, loginKind: "reset" });
    expect(mails.length).toBe(before + 1);
    expect(mails[mails.length - 1].to).toBe("owner@ben.test");
    expect(mails[mails.length - 1].data).toContain(`https://app.ben.test/reset/${"B".repeat(43)}`);
    expect(findBuyer(b.code)!.invited_at).toBeTruthy();
  });

  test("no site email: the card shows the link with Copy and says to send it yourself; Mark as invited records it", async () => {
    delete process.env.SITE_SMTP_URL;
    try {
      await call("POST", "/admin/buyers", { t: tok(await adminPage()), name: "Nora Nomail", email: "nora@example.com" });
      const b = buyerByEmail("nora@example.com");
      const page = (await call("GET", `/admin/b/${b.id}?tab=setup`)).body;
      const card = page.slice(page.indexOf('id="invite"'));
      expect(card).toContain("Email isn't set up on the setup site — copy and send it yourself");
      expect(card).toContain(`data-copy="http://localhost:4500/setup/${b.code}"`);
      expect(card).not.toContain("Send invite email to");
      const before = mails.length;
      const r = await call("POST", `/admin/b/${b.id}/assist/invite`, { t: tok(page) });
      expect(r.res.status).toBe(200);
      expect(r.body).toContain("Email isn&#39;t set up on the setup site — copy and send it yourself");
      expect(r.body).toContain(`data-copy="http://localhost:4500/setup/${b.code}"`);
      expect(mails.length).toBe(before);
      expect(buyerByEmail("nora@example.com").invited_at).toBeNull();
      await call("POST", `/admin/b/${b.id}/assist/mark-invited`, { t: tok(page) });
      expect(buyerByEmail("nora@example.com").invited_at).toBeTruthy();
    } finally {
      process.env.SITE_SMTP_URL = `smtp://127.0.0.1:${smtp.port}`;
    }
  });
});


test("eligible buyer receives the same private portal invitation shown in preview and copy", async () => {
  const created = await call("POST", "/admin/buyers", { t: tok(await adminPage()), owner: "Harbor Owner", name: "Harbor Fixture", email: "harbor@example.test" });
  const b = buyerByEmail("harbor@example.test");
  expect(created.body).toContain("/setup/" + b.code);
  const fingerprint = Buffer.from(b.code_hash).toString("hex");
  process.env.UNIFIED_BUYER_PORTAL = `buyer:${b.id}:${fingerprint}`;
  try {
    const before = mails.length;
    const preview = await call("GET", `/admin/b/${b.id}/email`);
    const link = preview.body.match(/<code id="invite-link">([^<]+)<\/code>/)?.[1];
    expect(link).toMatch(new RegExp("^http://localhost:4500/buyer/invite/" + b.id + "\\.[A-Za-z0-9_-]{43}$"));
    expect(preview.body).toContain("Open your buyer portal");
    expect(preview.body).not.toContain(b.code);
    expect((await call("GET", `/admin/b/${b.id}?tab=setup`)).body).toContain(link!);
    expect((await call("GET", `/admin/b/${b.id}`)).body).toContain(`data-copy="${link}"`);
    expect(mails.length).toBe(before);
    await call("POST", `/admin/b/${b.id}/assist/invite`, { t: tok(preview.body) });
    expect(mails.length).toBe(before + 1);
    expect(mails.at(-1)?.to).toBe("harbor@example.test");
    expect(mails.at(-1)?.data).toContain(link!);
    expect(mails.at(-1)?.data).not.toContain(b.code);
    const outside = buyerByEmail("wendy@example.com");
    expect(A.invitePreview(outside)?.link).toContain("/setup/" + outside.code);
    process.env.UNIFIED_BUYER_PORTAL = "1";
    const smtpUrl = process.env.SITE_SMTP_URL!;
    delete process.env.SITE_SMTP_URL;
    try { expect(A.invitePreview(b)?.link).toContain("/setup/" + b.code); }
    finally { process.env.SITE_SMTP_URL = smtpUrl; }
    const { addBuyer } = await import("../lib");
    const legacy = addBuyer("Legacy mailbox", "fixture@example.c");
    expect(A.invitePreview(legacy)?.link).toContain("/setup/" + legacy.code);
    const fresh = await call("POST", "/admin/buyers", { t: tok(await adminPage()), owner: "New Owner", name: "Fresh Fixture", email: "fresh@example.test" });
    const freshBuyer = buyerByEmail("fresh@example.test");
    expect(fresh.body).toContain(A.invitePreview(freshBuyer)!.link);
    expect(fresh.body).not.toContain(freshBuyer.code);

    // Complete the ordinary admin-created invitation through its mailed URL, real portal
    // routes and the loopback SMTP transport already used by this fixture.
    const freshPreview = A.invitePreview(freshBuyer)!;
    const beforeInvite = mails.length;
    const freshPage = await call("GET", `/admin/b/${freshBuyer.id}/email`);
    expect(freshPage.body).toContain(freshPreview.link);
    await call("POST", `/admin/b/${freshBuyer.id}/assist/invite`, { t: tok(freshPage.body) });
    expect(mails.length).toBe(beforeInvite + 1);
    expect(mails.at(-1)?.data).toContain(freshPreview.link);
    const { buyerPortalRoute } = await import("../buyer-portal");
    const jar = new Map<string, string>();
    const buyerVisit = async (path: string, form?: Record<string, string>) => {
      const headers = new Headers({ cookie: [...jar].map(([key, value]) => `${key}=${value}`).join("; ") });
      if (form) {
        headers.set("origin", "http://localhost:4500");
        headers.set("content-type", "application/x-www-form-urlencoded");
      }
      const response = await buyerPortalRoute(new Request(new URL(path, "http://localhost:4500").href, {
        method: form ? "POST" : "GET", headers, body: form && new URLSearchParams(form),
      }), "fresh-portal-fixture");
      if (!response) throw new Error("Buyer portal route was not mounted");
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(";")[0], eq = pair.indexOf("=");
        jar.set(pair.slice(0, eq), pair.slice(eq + 1));
      }
      return { response, html: await response.text() };
    };
    const entry = await buyerVisit(freshPreview.link);
    const selector = freshPreview.link.split("/").at(-1)!;
    expect(entry.html).toContain(`name="invite" value="${selector}"`);
    expect(entry.html).not.toContain(freshBuyer.code);
    const challenge = await buyerVisit("/buyer/code", { t: tok(entry.html), email: freshBuyer.email, invite: selector });
    for (let i = 0; i < 100 && mails.length === beforeInvite + 1; i++) await Bun.sleep(20);
    expect(mails.length).toBe(beforeInvite + 2);
    expect(mails.at(-1)?.to).toBe(freshBuyer.email);
    const code = /Your sign-in code is (\d{8})\./.exec(mails.at(-1)!.data)?.[1];
    if (!code) throw new Error("The fixture mailbox did not receive a portal code");
    const verified = await buyerVisit("/buyer/verify", { t: tok(challenge.html), code });
    expect(verified.response.status).toBe(303);
    expect(verified.response.headers.get("location")).toBe("/buyer");
    const home = await buyerVisit("/buyer");
    expect(home.html).toContain("Fresh Fixture");
    expect(home.html).toContain(`/setup/${freshBuyer.code}`);
    expect(home.html).not.toContain(b.code);
    expect(buyerByEmail(freshBuyer.email).id).toBe(freshBuyer.id);
    const savedLaunchFlag = process.env.UNIFIED_LAUNCH_PLANNING;
    process.env.UNIFIED_LAUNCH_PLANNING = "1";
    try {
      const { renewInvitation } = await import("../invite-renewal");
      const renewed = renewInvitation(freshBuyer.id, { confirmRenew: "1" }, ADMIN, code => code);
      if (!renewed.ok) throw new Error(renewed.message);
      const row = buyerByEmail(freshBuyer.email), freshRenewed = A.invitePreview(row)!;
      expect(freshRenewed.link).not.toBe(freshPreview.link);
      db().query("UPDATE agency_invite_expiry SET expires_at=? WHERE buyer_id=?").run(new Date(Date.now() - 1000).toISOString(), row.id);
      const expiredPage = await call("GET", `/admin/b/${row.id}?tab=setup`);
      const expiredCard = expiredPage.body.slice(expiredPage.body.indexOf('id="invite"'));
      expect(expiredCard).toContain("Their invitation has expired");
      expect(expiredCard).not.toContain(freshRenewed.link);
      expect(expiredCard).not.toContain("Send invite email to");
      expect(A.invitePreview(row)).toBeNull();
      const count = mails.length;
      const lastInvite = row.invited_at;
      expect((await A.sendInvite(row, ADMIN)).ok).toBe(false);
      expect(A.markInvitedByHand(row, ADMIN).ok).toBe(false);
      expect(mails.length).toBe(count);
      expect(buyerByEmail(row.email).invited_at).toBe(lastInvite);
    } finally {
      if (savedLaunchFlag === undefined) delete process.env.UNIFIED_LAUNCH_PLANNING;
      else process.env.UNIFIED_LAUNCH_PLANNING = savedLaunchFlag;
    }
  } finally { delete process.env.UNIFIED_BUYER_PORTAL; }
});

test("neutral mail styling preserves action URLs and matches the setup and portal previews", async () => {
  const { addBuyer, CONFIG } = await import("../lib");
  const { mailDeps } = await import("../mailer");
  const original = { siteUrl: CONFIG.siteUrl, productName: CONFIG.productName, sellerName: CONFIG.sellerName, deliver: mailDeps.deliver };
  const previousScope = process.env.UNIFIED_BUYER_PORTAL;
  const delivered: Parameters<typeof mailDeps.deliver>[1][] = [];
  // A realistic public hostname can contain the same brand name we remove from the email prose.
  // Nothing connects to it: mail is captured at the transport boundary.
  CONFIG.siteUrl = "https://setup.fixturevoice.test";
  CONFIG.productName = "fixturevoice";
  CONFIG.sellerName = "fixturevoice Technologies";
  mailDeps.deliver = async (_smtp, mail) => { delivered.push(mail); };
  try {
    for (const kind of ["setup", "portal"] as const) {
      if (kind === "portal") process.env.UNIFIED_BUYER_PORTAL = "1";
      else delete process.env.UNIFIED_BUYER_PORTAL;
      const b = addBuyer("fixturevoice Agency", `styled-${kind}@example.test`);
      updateSetup(b.id, (s) => { s.prefill = { agencyName: b.name, ownerName: "Casey", ownerEmail: b.email }; });
      const preview = A.invitePreview(b)!;
      expect(preview.link).toStartWith(`https://setup.fixturevoice.test/${kind === "portal" ? "buyer/invite" : "setup"}/`);
      expect(preview.text).toContain(preview.link);
      expect(preview.text).not.toContain("fixturevoice Agency");
      expect(preview.text).toContain("your AI receptionist agency Agency");
      const r = await A.sendInvite(b, ADMIN);
      expect(r).toMatchObject({ ok: true, kind, link: preview.link, mailed: true });
      expect(delivered.at(-1)).toMatchObject({ to: preview.to, subject: preview.subject, text: preview.text });
      expect(delivered.at(-1)?.html).toContain(`href="${preview.link}"`);
      expect(delivered.at(-1)?.html).not.toContain("fixturevoice Agency");
      expect(delivered.at(-1)?.html).toContain(preview.buttonLabel);
    }

    const dashboard = addBuyer("fixturevoice Agency", "fixturevoice-owner@example.test");
    const app = "https://app.fixturevoice.test";
    const reset = `${app}/reset/${"B".repeat(43)}`;
    updateSetup(dashboard.id, (s) => {
      s.phase = "done"; s.step = "done"; s.resultUrl = app;
      s.brand = { productName: dashboard.name, ownerEmail: dashboard.email, ownPhoneAccount: false };
    });
    sync.newSyncToken(dashboard.id);
    const r = await A.sendInvite(dashboard, ADMIN, Object.assign(async () => Response.json({ ok: true, url: reset, expiresInMinutes: 15 }), { preconnect: fetch.preconnect }));
    expect(r).toMatchObject({ ok: true, kind: "dashboard", link: reset, mailed: true, loginKind: "reset" });
    expect(delivered.at(-1)?.subject).toBe("your AI receptionist agency Agency is ready");
    expect(delivered.at(-1)?.text).toContain(reset);
    expect(delivered.at(-1)?.html).toContain(`href="${reset}"`);
    expect(delivered.at(-1)?.text).not.toContain("fixturevoice Agency");
    const first = await A.sendInvite(dashboard, ADMIN, Object.assign(async () => Response.json({ message: "No agency owner yet" }, { status: 409 }), { preconnect: fetch.preconnect }));
    expect(first).toMatchObject({ ok: true, kind: "dashboard", link: app + "/", mailed: true, loginKind: "first" });
    expect(delivered.at(-1)?.text).toContain(app + "/");
    expect(delivered.at(-1)?.text).toContain(dashboard.email);
    expect(delivered.at(-1)?.html).toContain(`href="${app}/"`);
  } finally {
    CONFIG.siteUrl = original.siteUrl;
    CONFIG.productName = original.productName;
    CONFIG.sellerName = original.sellerName;
    mailDeps.deliver = original.deliver;
    if (previousScope === undefined) delete process.env.UNIFIED_BUYER_PORTAL;
    else process.env.UNIFIED_BUYER_PORTAL = previousScope;
  }
});
