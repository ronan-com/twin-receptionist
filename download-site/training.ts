// Shared Twin training library. Call these handlers only after the ordinary
// operator or eligible buyer-portal session has been authenticated.
import { randomUUID } from "node:crypto";
import { db, now } from "./lib";
import { esc } from "./pages";
import { launchPlanningEnabled } from "./launch-planning";
import { sageBuyerPortalEnabled } from "./buyer-portal-eligibility";

export const trainingEnabled = () => launchPlanningEnabled() || sageBuyerPortalEnabled();
export const MAX_TRAINING_BYTES = 2 * 1024 * 1024;
const MAX_FORM = MAX_TRAINING_BYTES + 32 * 1024;
const MAX_ENTRIES = 50;
const idShape = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
type Mime = "video/mp4" | "video/webm";
type Video = { id: string; title: string; description: string; url: string; mime: Mime | null; created_at: string };
type VideoInput = { title: string; description?: string; url?: string; mime?: string; bytes?: Uint8Array };
type Result = { ok: true; id: string } | { ok: false; message: string };

function tables() {
  db().exec(`CREATE TABLE IF NOT EXISTS launch_training_videos (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '', mime TEXT, video BLOB, created_at TEXT NOT NULL,
    CHECK ((mime IS NULL AND video IS NULL AND url <> '') OR
      (mime IN ('video/mp4', 'video/webm') AND video IS NOT NULL AND url = '')),
    CHECK (video IS NULL OR length(video) BETWEEN 1 AND 2097152)
  )`);
}
export function trainingList(): Video[] {
  if (!trainingEnabled()) return [];
  tables();
  return db().query("SELECT id, title, description, url, mime, created_at FROM launch_training_videos ORDER BY created_at DESC, id DESC").all() as Video[];
}
function videoById(id: string): Video | null {
  if (!trainingEnabled() || !idShape.test(id)) return null;
  tables();
  return db().query("SELECT id, title, description, url, mime, created_at FROM launch_training_videos WHERE id = ?").get(id) as Video | null;
}
// Only explicit HTTPS external links; never proxied or prefetched. Arbitrary
// library links are not embedded; the pinned walkthrough below is the sole exception.
// Credentials, control characters, and local/internal destinations are rejected.
export function trainingHttps(raw: string): string {
  if (!raw || raw.length > 1000 || /[\x00-\x20\x7f\\]/.test(raw)) return "";
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password || u.port ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i.test(u.hostname) ||
        /(^|\.)(localhost|local|localdomain|internal)$/.test(u.hostname) || u.href.length > 1000) return "";
    return u.href;
  } catch { return ""; }
}
function validVideo(mime: string, bytes: Uint8Array): mime is Mime {
  if (!bytes.length || bytes.length > MAX_TRAINING_BYTES) return false;
  const b = Buffer.from(bytes);
  if (mime === "video/mp4") return b.length >= 12 && b.subarray(4, 8).toString("ascii") === "ftyp" &&
    b.readUInt32BE(0) >= 12 && b.readUInt32BE(0) <= b.length;
  if (mime === "video/webm") return b.length >= 16 && b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
    && b.subarray(4, Math.min(1024, b.length)).includes(Buffer.from("webm"));
  return false;
}
export function addTrainingVideo(input: VideoInput, original?: { id: string; createdAt: string }): Result {
  if (!trainingEnabled()) return { ok: false, message: "Training library is unavailable." };
  const title = input.title.trim(), description = (input.description || "").trim(), raw = (input.url || "").trim();
  const url = raw ? trainingHttps(raw) : "";
  const bytes = input.bytes;
  const mime = input.mime || "";
  if (!title || title.length > 100 || description.length > 500 || (raw && !url) ||
      (!!url === !!bytes) || (bytes && !validVideo(mime, bytes)))
    return { ok: false, message: "Enter a title and an HTTPS hosted video link, or upload a valid MP4/WebM video up to 2 MB." };
  const id = original?.id || randomUUID();
  const timestamp = original?.createdAt || now();
  if (!idShape.test(id) || !Number.isFinite(Date.parse(timestamp))) return { ok: false, message: "Invalid original training video metadata." };
  const createdAt = new Date(timestamp).toISOString();
  tables();
  return db().transaction((): Result => {
    if (db().query("SELECT 1 FROM launch_training_videos WHERE id = ?").get(id)) return { ok: false, message: "That video ID already exists." };
    const count = db().query("SELECT COUNT(*) AS n FROM launch_training_videos").get() as { n: number };
    if (count.n >= MAX_ENTRIES) return { ok: false, message: "Video library is full. Remove an older video first." };
    db().query("INSERT INTO launch_training_videos (id,title,description,url,mime,video,created_at) VALUES (?,?,?,?,?,?,?)")
      .run(id, title, description, url, bytes ? mime : null, bytes ? Buffer.from(bytes) : null, createdAt);
    return { ok: true, id };
  }).immediate();
}
export function removeTrainingVideo(id: string): boolean {
  if (!trainingEnabled() || !idShape.test(id)) return false;
  tables();
  return !!db().query("DELETE FROM launch_training_videos WHERE id = ?").run(id).changes;
}

/** Bounded multipart upload. Operator auth + same-origin are checked by the caller,
 * and the returned token must be verified before changing state. */
export async function readTrainingForm(req: Request): Promise<{ t: string; input: VideoInput } | null> {
  const type = req.headers.get("content-type") || "";
  if (!/^multipart\/form-data;\s*boundary=/i.test(type) || Number(req.headers.get("content-length") || 0) > MAX_FORM || !req.body) return null;
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = req.body.getReader();
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.length;
      if (size > MAX_FORM) { await reader.cancel(); return null; }
      chunks.push(next.value);
    }
    const form = await new Response(Buffer.concat(chunks), { headers: { "Content-Type": type } }).formData();
    const str = (name: string) => {
      const found = form.getAll(name);
      if (found.length !== 1 || typeof found[0] !== "string") throw new Error("Invalid form");
      return found[0];
    };
    const files = form.getAll("video");
    if (files.length > 1 || (files[0] && typeof files[0] === "string")) return null;
    const file = files[0] as File | undefined;
    if (file && (file.size > MAX_TRAINING_BYTES || (file.name && !file.size))) return null;
    return {
      t: str("t"),
      input: { title: str("title"), description: str("description"), url: str("url"),
        ...(file && file.size ? { mime: file.type, bytes: new Uint8Array(await file.arrayBuffer()) } : {}) },
    };
  } catch { return null; }
}

const lessons = [
  ["Understand your business", "Your business provides an AI receptionist that handles calls, enquiries and bookings. Your launch team helps with setup; you bring in and support customers."],
  ["Find your way around your dashboard", "Open your dashboard to add Clients, configure Receptionists, and review Calls and Bookings. Test your receptionist before making changes live."],
  ["Find your first customer", "Choose an industry you know, identify businesses that miss calls or need booking help, and offer a short personal demonstration."],
  ["Price and sell your service", "Know your costs, understand the business’s missed-call problem, demonstrate the receptionist and agree a clear service, price and next step."],
  ["Bring a customer onboard", "Add the business, create an onboarding link and let the manager complete its details, hours, services and greeting. Test a real call, booking and confirmation together."],
  ["Run your business each day", "Review calls, bookings, external app syncs and changes or cancellations. Check payments and update billing status in your agency dashboard."],
];
const guides = () => `<section class="card"><h2>Six short guides</h2>${lessons.map(([title, text]) => `<details><summary>${esc(title)}</summary><p>${esc(text)}</p></details>`).join("")}</section>`;
const external = (url: string, label: string) => `<a class="btn p" href="${esc(url)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${esc(label)}</a>`;
// Pinned Twin v37 OutreachWalkthrough (src/Portal.tsx:813–842). Only this
// reviewed recording, not arbitrary operator-added external links, may be embedded.
const outreachOrigin = "https://www.loom.com";
const outreachId = "9351d9496349412a9f5ee2931ba7c112";
const outreachShare = outreachOrigin + "/share/" + outreachId;
export const outreachEmbed = outreachOrigin + "/embed/" + outreachId;
export function outreachWalkthrough(allowEmbed = false): string {
  const configured = (process.env.TRAINING_OUTREACH_URL || "").trim();
  const url = configured ? trainingHttps(configured) : outreachShare;
  const approved = url === outreachShare || url === outreachEmbed;
  const title = "Email Outreach System to Get Clients";
  const player = allowEmbed && approved
    ? `<iframe src="${outreachEmbed}" title="${title}" width="100%" height="230" loading="lazy" referrerpolicy="no-referrer" allow="fullscreen; picture-in-picture" allowfullscreen></iframe>`
    : "";
  const fallback = url ? external(approved ? outreachShare : url, approved ? "Open in Loom" : "Open walkthrough") : "<p>The walkthrough recording is unavailable.</p>";
  return `<section class="card" aria-labelledby="marketing-video-title"><p>Start here${approved ? " · 16-minute walkthrough" : ""}</p><h2 id="marketing-video-title">${approved ? title : "Email outreach walkthrough"}</h2><p>Start here to learn how to find customers with email outreach.</p>${player}<p>${fallback}</p></section>`;
}
/** Buyer and owner share the same newest-first list and watch page. Base must be
 * the caller's own fixed route (`/buyer/training` or `/admin/training`). */
export function trainingView(base: string, id?: string): string | null {
  if (!trainingEnabled() || !["/buyer/training", "/admin/training"].includes(base)) return null;
  const owner = base === "/admin/training";
  if (id) {
    const v = videoById(id);
    if (!v) return null;
    const link = trainingHttps(v.url);
    const player = v.mime ? `<video controls preload="metadata" width="100%" src="${base}/${v.id}/media">Your browser cannot play this video.</video>`
      : link ? external(link, "Open video") : "<p>This video link is unavailable.</p>";
    return `<section class="card"><h2>${esc(v.title)}</h2><p>${esc(v.description)}</p>${player}<p><a href="${base}">Back to training library</a></p></section>`;
  }
  const videos = trainingList();
  if (owner) return outreachWalkthrough() + (!videos.length ? '<section class="card"><p>More walkthroughs coming soon.</p></section>' : "");
  return outreachWalkthrough(true) + guides() + `<section class="card"><h2>Training videos</h2>${videos.length ? videos.map(v => `<article><h3>${esc(v.title)}</h3><p>${esc(v.description)}</p><p><a class="btn o" href="${base}/${v.id}">Watch</a></p></article>`).join("") : "<p>More walkthroughs coming soon.</p>"}</section>`;
}
export function trainingAdminForms(token: string) {
  const t = esc(token);
  return `<section class="card"><h1>Training library</h1><p class="lead">Publish recorded walkthroughs to all eligible buyer workspaces.</p>
  <form method="post" action="/admin/training/add" enctype="multipart/form-data">
  <input type="hidden" name="t" value="${t}">
  <label class="f" for="training-title">Video title</label><input id="training-title" name="title" required maxlength="100">
  <label class="f" for="training-description">Description (optional)</label><textarea id="training-description" name="description" maxlength="500"></textarea>
  <label class="f" for="training-url">Hosted HTTPS video URL</label><input id="training-url" name="url" type="url" maxlength="1000">
  <label class="f" for="training-file">Or upload an MP4/WebM video (up to 2 MB)</label><input id="training-file" name="video" type="file" accept="video/mp4,video/webm">
  <p><button type="submit" class="btn p">Add video</button></p></form></section>
  ${trainingList().map(v => `<section class="card"><h2>${esc(v.title)}</h2><p>${esc(v.description)}</p><p><a class="btn o" href="/admin/training/${v.id}">Watch</a></p>
  <details><summary>Remove video</summary><p>This removes it from all buyer workspaces.</p><form method="post" action="/admin/training/${v.id}/remove"><input type="hidden" name="t" value="${t}"><button class="btn o" type="submit">Confirm removal</button></form></details></section>`).join("")}`;
}
/** Authenticated same-origin media with a single byte range for seeking. No
 * path reads or remote fetches: the BLOB lives in the same SQLite row. */
export function trainingMedia(id: string, req: Request): Response | null {
  if (!trainingEnabled() || !idShape.test(id) || !["GET", "HEAD"].includes(req.method)) return null;
  tables();
  const v = db().query("SELECT mime, video FROM launch_training_videos WHERE id = ? AND video IS NOT NULL").get(id) as { mime: Mime; video: Uint8Array } | null;
  if (!v || !["video/mp4", "video/webm"].includes(v.mime)) return null;
  const total = v.video.length;
  const headers: Record<string, string> = { "Content-Type": v.mime, "Accept-Ranges": "bytes", "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin", "Content-Security-Policy": "default-src 'none'; sandbox", "Referrer-Policy": "no-referrer" };
  const range = req.headers.get("range");
  let start = 0, end = total - 1;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m || (!m[1] && !m[2])) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${total}` } });
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), end); }
    else start = Math.max(0, total - Number(m[2]));
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= total)
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${total}` } });
    headers["Content-Range"] = `bytes ${start}-${end}/${total}`;
  }
  headers["Content-Length"] = String(end - start + 1);
  return new Response(req.method === "HEAD" ? null : Buffer.from(v.video.subarray(start, end + 1)), { status: range ? 206 : 200, headers });
}
