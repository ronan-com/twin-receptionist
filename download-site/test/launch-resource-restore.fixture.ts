// Executed by launch-resource-restore.test.ts with generated directories only.
// All accounts, mailbox messages, video bytes and contacts below are synthetic.
import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import type { Buyer } from "../lib";
import type { SalesOffer, SalesPackage } from "../sales-offers";

const mode = process.argv[2];
const root = realpathSync(process.argv[3] || "");
assert(mode === "seed" || mode === "restore");
assert(dirname(root) === realpathSync(tmpdir()) && basename(root).startsWith("launch-resource-restore-"));
assert.equal(readFileSync(join(root, "fixture-owned"), "utf8"), "synthetic-launch-resource-restore\n");
const dir = join(root, mode === "seed" ? "source" : "restored");
assert.equal(realpathSync(dir), dir);
assert.equal(existsSync(join(dir, "site.db")), mode === "restore");

const site = "https://setup.example.test";
Object.assign(process.env, {
  DATA_DIR: dir, SITE_URL: site, SETUP_SECRET_KEY: Buffer.alloc(32, 13).toString("base64"),
  UNIFIED_LAUNCH_PLANNING: "1", UNIFIED_BUYER_PORTAL: "1", TRAINING_OUTREACH_URL: "",
});
const { db, findBuyer, revokeBuyer } = await import("../lib");
const { addLaunchBuyer } = await import("../launch-planning");
const { addTrainingVideo, trainingList, removeTrainingVideo } = await import("../training");
const { handleSalesOffer, readSalesOffer, getPublishedSalesOffer } = await import("../sales-offers");
const { websiteDocument } = await import("../website");
const { getWebsiteSettings } = await import("../website-settings");
const tickets = await import("../tickets");
const { buyerPortalRoute } = await import("../buyer-portal");
const { browser, csrf, delivered, deps, requestCode } = await import("./buyer-portal-browser");
tickets.ticketHooks.notifyNewTicket = async () => {};
const d = db();
const mp4 = Buffer.from([0,0,0,16,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d,0,0,0,0,0x42,0x09,0x78,0x21]);
const videoTitle = "Synthetic saved training upload";
const labels = {
  a: { brand: "Harbor Restore Voice", email: "private-harbor@example.test", domain: "harbor.example.test", publicEmail: "public-harbor@example.test", publicPhone: "+61255500000", preset: "calla", industry: "Childcare centres", publicOffer: "Harbor public offer", draftOffer: "Harbor private draft", subject: "Harbor private support", message: "Harbor confidential fixture message", reply: "Harbor support fixture response" },
  b: { brand: "River Restore Voice", email: "private-river@example.test", domain: "river.example.test", publicEmail: "public-river@example.test", publicPhone: "+61255500001", preset: "remi", industry: "Healthcare clinics", publicOffer: "River public offer", draftOffer: "River private draft", subject: "River private support", message: "River confidential fixture message", reply: "River support fixture response" },
  revoked: { brand: "Inactive Restore Voice", email: "private-inactive@example.test", domain: "inactive.example.test", publicEmail: "public-inactive@example.test", publicPhone: "+61255500002", preset: "ava", industry: "Trades and home services", publicOffer: "Inactive public offer", draftOffer: "Inactive private draft", subject: "Inactive private support", message: "Inactive confidential fixture message", reply: "Inactive support fixture response" },
};
type Label = typeof labels.a;
type Client = ReturnType<typeof browser>;
type Row = { id: number; code: string; supportId: number; settingsRevision: number };
type Manifest = { a: Row; b: Row; revoked: Row; revokedCookies: [string,string][]; videoId: string; savedHtml: { a: string; b: string } };

function fixture(label: Label) {
  const b = addLaunchBuyer({
    name: "Private fixture account", owner: "Fixture owner", email: label.email, actor: "fixture@example.test",
    plan: { brand: label.brand, domain: label.domain, website: `https://${label.domain}/`, websiteState: "published" },
  });
  assert(b);
  return b;
}
async function signIn(b: Buyer) {
  const client = browser();
  const codeForm = await requestCode(client, b.email);
  const code = delivered.filter(m => m.email === b.email).at(-1)?.code;
  assert(code);
  assert.equal((await client.visit("/buyer/verify", { t: csrf(codeForm.html), code })).location, "/buyer");
  return client;
}
const input = (name: string, html: string) => {
  const match = new RegExp('name="' + name + '" value="([^"]+)"').exec(html);
  assert(match, "Expected form field: " + name);
  return match[1];
};
const pkg = (name: string): SalesPackage => ({ name, price: "A$123/month", includes: "Synthetic reception service" });
function saveForm(offer: SalesOffer, name: string) {
  const p = pkg(name);
  const form = new URLSearchParams({ offerAction: "save", revision: String(offer.revision), inherited: offer.inherited ? "1" : "0" });
  for (let i=0; i<12; i++) for (const field of ["name","price","includes"] as const) form.set(field + "-" + i, i === 0 ? p[field] : "");
  return form;
}
const publishForm = (offer: SalesOffer) => new URLSearchParams({
  offerAction: "publish", revision: String(offer.revision), inherited: offer.inherited ? "1" : "0", websiteRevision: String(offer.websiteRevision),
});
async function seedResources(b: Buyer, label: Label, client: Client) {
  const website = await client.visit("/buyer/website");
  assert.equal(website.res.status, 200);
  assert.equal((await client.visit("/buyer/website/settings", {
    t: csrf(website.html), websiteSettingsRevision: input("websiteSettingsRevision", website.html), confirmPublic: "1",
    preset: label.preset, industry: label.industry, publicEmail: label.publicEmail, publicPhone: label.publicPhone,
  })).location, "/buyer/website");
  assert(handleSalesOffer(d, b.id, saveForm(readSalesOffer(d, b.id), label.publicOffer)).ok);
  assert(handleSalesOffer(d, b.id, publishForm(readSalesOffer(d, b.id))).ok);
  assert(handleSalesOffer(d, b.id, saveForm(readSalesOffer(d, b.id), label.draftOffer)).ok);
  const support = await client.visit("/buyer/support");
  const created = await client.visit("/buyer/support", { t: csrf(support.html), subject: label.subject, message: label.message });
  assert.equal(created.res.status, 303);
  assert(created.location);
  const supportId = Number(created.location.split("/").at(-1));
  assert(Number.isSafeInteger(supportId) && supportId > 0);
  assert(tickets.replyToTicket(supportId, "fixture-operator@example.test", label.reply).ok);
  return { id: b.id, code: b.code, supportId, settingsRevision: getWebsiteSettings(b.id).revision };
}
async function checkRange(client: Client, id: string) {
  const path = "/buyer/training/" + id + "/media";
  const cookie = [...client.cookies].map(([name,value]) => name + "=" + value).join("; ");
  const raw = (range?: string, method = "GET") => buyerPortalRoute(new Request(site+path, { method, headers: {
    host: "setup.example.test", cookie, ...(range ? { range } : {}),
  } }), "fixture-media", deps);
  const full = await raw();
  assert(full);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get("content-type"), "video/mp4");
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), mp4);
  const range = await raw("bytes=4-7");
  assert(range);
  assert.equal(range.status, 206);
  assert.equal(range.headers.get("content-range"), "bytes 4-7/" + mp4.length);
  assert.equal(await range.text(), "ftyp");
  const suffix = await raw("bytes=-4");
  assert(suffix);
  assert.equal(suffix.status, 206);
  assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), mp4.subarray(-4));
  const out = await raw("bytes=999-999");
  assert.equal(out?.status, 416);
  const head = await raw(undefined, "HEAD");
  assert.equal(head?.headers.get("content-length"), String(mp4.length));
  assert.equal((await head?.arrayBuffer())?.byteLength, 0);
}
function zipDocument(bytes: Buffer) {
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  const nameLength = bytes.readUInt16LE(26), extraLength = bytes.readUInt16LE(28);
  assert.equal(bytes.subarray(30,30+nameLength).toString(), "index.html");
  const offset = 30+nameLength+extraLength;
  return bytes.subarray(offset,offset+bytes.readUInt32LE(18)).toString();
}
async function checkResources(b: Buyer, row: Row, label: Label, otherRow: Row, other: Label, client: Client, savedHtml: string, status: "closed"|"waiting") {
  const settings = getWebsiteSettings(b.id);
  assert.equal(settings.revision, row.settingsRevision);
  assert.equal(settings.email, label.publicEmail);
  assert.equal(settings.phone, label.publicPhone);
  assert.equal(settings.preset, label.preset);
  assert.equal(settings.industry, label.industry);
  const sales = readSalesOffer(d,b.id);
  assert.deepEqual(sales.packages, [pkg(label.draftOffer)]);
  assert.equal(sales.revision,2);
  assert.equal(sales.websiteRevision,1);
  assert.equal(sales.websitePublished,false);
  assert.deepEqual(getPublishedSalesOffer(d,b.id)?.packages,[pkg(label.publicOffer)]);
  const packages = await client.visit("/buyer/packages");
  assert(packages.html.includes(label.draftOffer));
  assert(!packages.html.includes(other.draftOffer));
  const website = await client.visit("/buyer/website");
  assert(website.html.includes(label.publicEmail) && website.html.includes(label.brand));
  assert(!website.html.includes(other.publicEmail));
  const preview = await client.visit("/buyer/website/preview?buyerId=" + otherRow.id);
  assert.equal(preview.res.status,200);
  assert.equal(preview.html,savedHtml);
  assert(preview.html.includes(label.brand) && preview.html.includes(label.publicOffer));
  assert(preview.html.includes("mailto:" + label.publicEmail));
  assert(preview.html.includes("tel:" + label.publicPhone));
  for (const privateValue of [label.draftOffer, label.email, b.code, other.brand, other.publicEmail, other.publicOffer, other.draftOffer, otherRow.code])
    assert(!preview.html.includes(privateValue));
  const cookie = [...client.cookies].map(([name,value]) => name + "=" + value).join("; ");
  const download = await buyerPortalRoute(new Request(site + "/buyer/website/download", { headers: { cookie } }), "fixture-download", deps);
  assert.equal(download?.status,200);
  assert.equal(zipDocument(Buffer.from(await download!.arrayBuffer())),savedHtml);

  const support = await client.visit("/buyer/support");
  assert(support.html.includes(label.subject));
  assert(!support.html.includes(other.subject));
  const thread = await client.visit("/buyer/support/" + row.supportId);
  assert.equal(thread.res.status,200);
  assert(thread.html.includes(label.message) && thread.html.includes(label.reply));
  assert(!thread.html.includes(other.message) && !thread.html.includes(other.reply));
  assert.equal(tickets.ticketById(row.supportId)?.status,status);
  assert(!tickets.ticketUpdates(b.id,0).items.length);
  const foreign = await client.visit("/buyer/support/" + otherRow.supportId);
  assert.equal(foreign.res.status,404);
  assert(!foreign.html.includes(other.message));
  const refused = await client.visit("/buyer/support/" + otherRow.supportId + "/reply", { t: csrf((await client.visit("/buyer")).html), message: "Foreign reply must not be saved" });
  assert.equal(refused.res.status,404);
  assert.equal(tickets.messagesOf(otherRow.supportId).length,2);
}
try {
  const path = join(root, "manifest.json");
  if (mode === "seed") {
    const a = fixture(labels.a), b = fixture(labels.b), inactive = fixture(labels.revoked);
    const av = await signIn(a), bv = await signIn(b), cv = await signIn(inactive);
    const video = addTrainingVideo({ title: videoTitle, description: "Synthetic MP4 byte transport fixture", mime: "video/mp4", bytes: mp4 });
    assert(video.ok);
    await checkRange(av,video.id);
    const ar = await seedResources(a,labels.a,av), br = await seedResources(b,labels.b,bv), cr = await seedResources(inactive,labels.revoked,cv);
    assert(tickets.setTicketStatus(ar.supportId,"closed"));
    // Revocation is recorded before this point-in-time backup. Restoring snapshots
    // cannot recover revocations that happen after the snapshot.
    revokeBuyer(inactive.id);
    assert.equal((await cv.visit("/buyer/support")).res.status,403);
    const aHtml = websiteDocument(a.id), bHtml = websiteDocument(b.id);
    assert(aHtml && bHtml);
    const manifest: Manifest = { a: ar, b: br, revoked: cr, revokedCookies: [...cv.cookies], videoId: video.id, savedHtml: { a: aHtml, b: bHtml } };
    writeFileSync(path, JSON.stringify(manifest), { mode: 0o600 });
    assert.deepEqual(d.query("PRAGMA integrity_check").get(),{ integrity_check: "ok" });
    assert(!existsSync(join(root,"snapshot.db")));
    d.query("VACUUM INTO ?").run(join(root,"snapshot.db"));
    // Mutate only the source after VACUUM; restored bytes and drafts must still
    // represent the earlier snapshot, demonstrating isolation/point-in-time.
    assert(removeTrainingVideo(video.id));
    assert(handleSalesOffer(d,b.id,saveForm(readSalesOffer(d,b.id),"Source-only later draft")).ok);
  } else {
    const manifest = JSON.parse(readFileSync(path,"utf8")) as Manifest;
    assert.deepEqual(d.query("PRAGMA integrity_check").get(),{ integrity_check: "ok" });
    assert.deepEqual(d.query("PRAGMA foreign_key_check").all(),[]);
    const a = findBuyer(manifest.a.code), b = findBuyer(manifest.b.code);
    assert(a && b && a.id === manifest.a.id && b.id === manifest.b.id);
    assert.equal(a.email,labels.a.email);
    assert.equal(b.email,labels.b.email);
    const av = await signIn(a), bv = await signIn(b);
    assert(trainingList().some(v => v.id === manifest.videoId && v.title === videoTitle && v.mime === "video/mp4"));
    assert((await av.visit("/buyer/training")).html.includes(videoTitle));
    assert((await bv.visit("/buyer/training")).html.includes(videoTitle));
    await checkRange(av,manifest.videoId);
    await checkRange(bv,manifest.videoId);
    const anonymousMedia = await buyerPortalRoute(new Request(site+"/buyer/training/"+manifest.videoId+"/media"), "fixture-anonymous", deps);
    assert.equal(anonymousMedia?.status,403);
    await checkResources(a,manifest.a,labels.a,manifest.b,labels.b,av,manifest.savedHtml.a,"closed");
    await checkResources(b,manifest.b,labels.b,manifest.a,labels.a,bv,manifest.savedHtml.b,"waiting");
    assert.equal((await av.visit("/buyer/support/" + manifest.a.supportId + "/reply", { t: csrf((await av.visit("/buyer")).html), message: "Closed ticket must stay closed" })).res.status,409);

    const revoked = d.query("SELECT revoked_at FROM buyers WHERE id=?").get(manifest.revoked.id) as { revoked_at: string|null };
    assert(revoked.revoked_at);
    const old = browser();
    for (const [name,value] of manifest.revokedCookies) old.cookies.set(name,value);
    for (const route of ["/buyer/training", "/buyer/packages", "/buyer/website", "/buyer/website/preview", "/buyer/support/" + manifest.revoked.supportId])
      assert.equal((await old.visit(route)).res.status,403);
    const count = delivered.length;
    await requestCode(browser(),labels.revoked.email);
    assert.equal(delivered.length,count,"A revoked restored mailbox must not receive a sign-in code");
    assert.equal((await av.visit("/buyer/support/" + manifest.revoked.supportId)).res.status,404);
    assert.equal((await bv.visit("/buyer/support/" + manifest.revoked.supportId)).res.status,404);
    assert.equal(tickets.ticketById(manifest.revoked.supportId)?.status,"waiting");
    assert.equal(websiteDocument(manifest.revoked.id),null);
  }
} finally { d.close(); }
