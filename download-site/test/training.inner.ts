import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "training-fixture-"));
const site = "https://setup.example.test";
Object.assign(process.env, {
  DATA_DIR: dir, SITE_URL: site, SETUP_SECRET_KEY: Buffer.alloc(32, 6).toString("base64"),
  ADMIN_EMAILS: "operator@example.test", UNIFIED_LAUNCH_PLANNING: "1", UNIFIED_BUYER_PORTAL: "1", TRAINING_OUTREACH_URL: "",
});
const { db } = await import("../lib");
const { adminRoute, newAdminLink } = await import("../admin-web");
const { addTrainingVideo, trainingList, trainingView, trainingMedia, outreachWalkthrough, MAX_TRAINING_BYTES } = await import("../training");
afterAll(() => { db().close(); rmSync(dir, { recursive: true, force: true }); });

async function route(path: string, cookie = "", body?: FormData | URLSearchParams, origin = site, range?: string) {
  const url = new URL(path, site);
  const req = new Request(url.href, { method: body ? "POST" : "GET", headers: { cookie, origin, ...(range ? { range } : {}) }, body });
  return adminRoute(req, url, {
    ip: "training-fixture", sameOrigin: req => req.headers.get("origin") === site,
    readForm: async req => Object.fromEntries(new URLSearchParams(await req.text())),
    html: (body, status = 200) => new Response(body, { status }),
    redirect: (to, extra) => new Response(null, { status: 303, headers: { Location: to, ...extra } }),
  });
}
const link = "https://video.example.test/watch/fixture";
function form(t: string, title: string, options: { url?: string; file?: File } = {}) {
  const f = new FormData();
  f.set("t", t); f.set("title", title); f.set("description", "Fixture description"); f.set("url", options.url || "");
  if (options.file) f.set("video", options.file);
  return f;
}
const bytes = Buffer.from([0,0,0,16,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d,0,0,0,0]);
// A synthetic MP4 file signature only, not a real recording. Tests storage and
// HTTP byte transport, not browser video decoding.

test("operators publish links and short uploads; buyers get a read-only library and the selected media", async () => {
  expect((await route("/admin/training")).status).toBe(303);
  const login = await route(new URL(newAdminLink("operator@example.test")).pathname, "", new URLSearchParams());
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const page = await route("/admin/training", cookie);
  expect(page.status).toBe(200);
  const t = (await page.text()).match(/name="t" value="([^"]+)"/)![1];
  expect((await route("/admin/training/add", cookie, form(t, "<Fixture guide>", { url: link }))).status).toBe(303);
  expect((await route("/admin/training/add", cookie, form(t, "Short recording", { file: new File([bytes], "fixture.mp4", { type: "video/mp4" }) }))).status).toBe(303);
  const [upload, hosted] = trainingList().sort((a, b) => a.mime ? -1 : b.mime ? 1 : 0);
  expect(upload.mime).toBe("video/mp4");
  expect(hosted.url).toBe(link);
  const buyer = trainingView("/buyer/training")!;
  expect(buyer).toContain("Six short guides");
  expect(buyer).toContain("&lt;Fixture guide&gt;");
  expect(buyer).toContain("Short recording");
  expect(buyer).not.toContain("/admin/");
  const watch = trainingView("/buyer/training", hosted.id)!;
  expect(watch).toContain(link);
  expect(watch).toContain('rel="noopener noreferrer"');
  expect(trainingView("/buyer/training", upload.id)).toContain(`/buyer/training/${upload.id}/media`);
  expect((await route("/admin/training/" + upload.id + "/media")).status).toBe(303);
  const media = await route("/admin/training/" + upload.id + "/media", cookie, undefined, site, "bytes=4-7");
  expect(media.status).toBe(206);
  expect(media.headers.get("content-range")).toBe("bytes 4-7/16");
  expect(media.headers.get("content-type")).toBe("video/mp4");
  expect(await media.text()).toBe("ftyp");
  expect((await route("/admin/training/" + upload.id + "/remove", cookie, new URLSearchParams({ t }))).status).toBe(303);
  expect(trainingMedia(upload.id, new Request(site + "/buyer/training/" + upload.id + "/media"))).toBeNull();
  expect(trainingView("/buyer/training", upload.id)).toBeNull();
});

test("reviewed original IDs and dates are preserved; invalid inputs do not create entries; flag-off hides training", () => {
  const original = { id: "f8a8dfc6-48ed-4626-a872-7e1c2f62c729", createdAt: "2024-01-01T00:00:00.000Z" };
  expect(addTrainingVideo({ title: "Imported guide", url: link }, original)).toEqual({ ok: true, id: original.id });
  expect(trainingList().find(v => v.id === original.id)?.created_at).toBe(original.createdAt);
  expect(addTrainingVideo({ title: "Duplicate", url: link }, original).ok).toBe(false);
  expect(addTrainingVideo({ title: "Oversize", mime: "video/mp4", bytes: Buffer.alloc(MAX_TRAINING_BYTES + 1) }).ok).toBe(false);
  expect(addTrainingVideo({ title: "Not video", mime: "video/mp4", bytes: Buffer.from("not a video") }).ok).toBe(false);
  expect(addTrainingVideo({ title: "Bad address", url: "http://video.example.test/" }).ok).toBe(false);
  process.env.UNIFIED_LAUNCH_PLANNING = "0";
  process.env.UNIFIED_BUYER_PORTAL = "0";
  expect(trainingView("/buyer/training")).toBeNull();
  expect(trainingList()).toEqual([]);
  process.env.UNIFIED_LAUNCH_PLANNING = "1";
  process.env.UNIFIED_BUYER_PORTAL = "1";
  expect(trainingList().some(v => v.id === original.id)).toBe(true);
});


test("only the pinned walkthrough is embedded; hosted library and configured alternatives remain explicit links", () => {
  const saved = process.env.TRAINING_OUTREACH_URL;
  try {
    process.env.TRAINING_OUTREACH_URL = "";
    const buyer = trainingView("/buyer/training")!;
    expect(buyer).toContain('src="https://www.loom.com/embed/9351d9496349412a9f5ee2931ba7c112"');
    expect(buyer).toContain('href="https://www.loom.com/share/9351d9496349412a9f5ee2931ba7c112"');
    expect(trainingView("/admin/training")).not.toContain("<iframe");
    for (const url of ["https://www.loom.com/embed/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "https://training.example.test/watch"]) {
      process.env.TRAINING_OUTREACH_URL = url;
      const view = outreachWalkthrough(true);
      expect(view).not.toContain("<iframe");
      expect(view).toContain(`href="${url}"`);
    }
    process.env.TRAINING_OUTREACH_URL = "javascript:alert(1)";
    expect(outreachWalkthrough(true)).not.toContain("javascript:");
    expect(outreachWalkthrough(true)).not.toContain("<iframe");
  } finally {
    if (saved === undefined) delete process.env.TRAINING_OUTREACH_URL;
    else process.env.TRAINING_OUTREACH_URL = saved;
  }
});
