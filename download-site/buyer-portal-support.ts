// Buyer-portal support uses the existing Sage desk without exposing app or wizard conversations.
import { randomUUID } from "node:crypto";
import { db, now, type Buyer } from "./lib";
import { esc } from "./pages";
import { messagesOf, ticketById, text, touch, type Ticket } from "./tickets";

const MAX_SUBJECT = 160, MAX_MESSAGE = 750, MAX_OPEN = 50;
const prefix = "/buyer/support";
const statusLabel = { open: "Open", waiting: "Waiting for your reply", closed: "Closed" };
const date = (at: string) => esc(at.slice(0, 16).replace("T", " ")) + " UTC";
const multiline = (body: string) => esc(body).replace(/\n/g, "<br>");
const subjectInput = '<div class="field"><label for="subject">Subject</label><input id="subject" name="subject" maxlength="' + MAX_SUBJECT + '" required></div>';
const messageInput = '<div class="field"><label for="message">Message</label><textarea id="message" name="message" rows="5" maxlength="' + MAX_MESSAGE + '" required></textarea><p class="hint">Do not include passwords or API keys.</p></div>';

export function supportPath(path: string): { id?: number; reply: boolean } | null {
  if (path === prefix) return { reply: false };
  const m = /^\/buyer\/support\/([1-9]\d{0,14})(\/reply)?$/.exec(path);
  return m ? { id: Number(m[1]), reply: !!m[2] } : null;
}

function ownTicket(b: Buyer, id: number): Ticket | null {
  const t = ticketById(id);
  return t?.buyer_id === b.id && t.source === "portal" ? t : null;
}

type Page = { title: string; content: string; status: number };
export function buyerSupportPage(b: Buyer, hidden: string, id?: number, problem = "", status = 200, prefill = ""): Page {
  const notice = problem ? `<p class="notice warn">${esc(problem)}</p>` : "";
  if (id === undefined) {
    const rows = db().query("SELECT * FROM tickets WHERE buyer_id = ? AND source = 'portal' ORDER BY updated_at DESC, id DESC LIMIT 300").all(b.id) as Ticket[];
    const formSubject = prefill ? subjectInput.replace('name="subject"', `name="subject" value="${esc(prefill)}"`) : subjectInput;
    const formMessage = prefill ? messageInput.replace("</textarea>", "Please recommend a business name for me.</textarea>") : messageInput;
    return { title: "How can we help?", status, content: `<p><a href="/buyer">← Your buyer portal</a></p>
<section class="card"><h2>New support request</h2><p>Contact your launch support team about questions or setup issues.</p>${notice}
<form action="${prefix}" method="post">${hidden}${formSubject}${formMessage}<button class="btn" type="submit">Submit request</button></form></section>
<section class="card"><h2>Your support requests</h2>
${rows.length ? `<ul>${rows.map(t => `<li><a href="${prefix}/${t.id}">${esc(t.subject)}</a> · ${statusLabel[t.status]} · ${date(t.updated_at)}</li>`).join("")}</ul>` : "<p>No support requests yet. Your support conversations will appear here.</p>"}</section>` };
  }
  const t = ownTicket(b, id);
  if (!t) return { title: "Support request unavailable", status: 404, content: `<a href="${prefix}">← Your support requests</a>` };
  return { title: t.subject, status, content: `<p><a href="${prefix}">← Your support requests</a></p>
<section class="card"><p><b>${statusLabel[t.status]}</b> · opened ${date(t.created_at)}</p>
${messagesOf(t.id).map(m => `<article><h3>${m.author === "support" ? "Launch support" : "You"}</h3><p class="hint">${date(m.at)}</p><p>${multiline(m.body)}</p></article>`).join("")}
${notice}
${t.status === "closed" ? '<p>This request is closed. To get more help, <a href="/buyer/support">submit a new request</a>.</p>' : `<form action="${prefix}/${t.id}/reply" method="post">${hidden}${messageInput}<button class="btn" type="submit">Send reply</button></form>`}</section>` };
}

export type SupportResult = { ok: true; id: number; created?: { id: number; buyerId: number; subject: string } } | { ok: false; status: number; message: string };
/** Called in an immediate transaction that also checks the authenticated buyer's current eligibility. */
export function submitBuyerSupport(b: Buyer, form: URLSearchParams, id?: number): SupportResult {
  const raw = form.get("message") || "";
  const body = text(raw, MAX_MESSAGE, true);
  if (raw.length > MAX_MESSAGE || !body) return { ok: false, status: 400, message: "Write a message of 750 characters or fewer." };
  const d = db(), at = now();
  if (id !== undefined) {
    const t = ownTicket(b, id);
    if (!t) return { ok: false, status: 404, message: "Support request unavailable." };
    if (t.status === "closed") return { ok: false, status: 409, message: "This request is closed." };
    d.query("INSERT INTO ticket_messages (ticket_id, author, body, at) VALUES (?, 'agency', ?, ?)").run(t.id, body, at);
    touch(t.id, "open");
    return { ok: true, id: t.id };
  }
  const rawSubject = form.get("subject") || "", subject = text(rawSubject, MAX_SUBJECT);
  if (rawSubject.length > MAX_SUBJECT || !subject) return { ok: false, status: 400, message: "Write a subject of 160 characters or fewer." };
  const open = d.query("SELECT COUNT(*) AS n FROM tickets WHERE buyer_id = ? AND source = 'portal' AND status <> 'closed'").get(b.id) as { n: number };
  if (open.n >= MAX_OPEN) return { ok: false, status: 429, message: "You have too many open requests. Continue an existing conversation." };
  const r = d.query("INSERT INTO tickets (buyer_id, app_id, subject, status, from_name, created_at, updated_at, source) VALUES (?, ?, ?, 'open', ?, ?, ?, 'portal')")
    .run(b.id, randomUUID(), subject, "Buyer", at, at);
  const ticketId = Number(r.lastInsertRowid);
  d.query("INSERT INTO ticket_messages (ticket_id, author, body, at) VALUES (?, 'agency', ?, ?)").run(ticketId, body, at);
  return { ok: true, id: ticketId, created: { id: ticketId, buyerId: b.id, subject } };
}
