// Offline import of the v37 launch-support threads after stable buyer reconciliation.
// No site configuration, ticket hooks, network, installed-app events or notifications.
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { twinIdPattern } from "./launch-reconcile";

type Message = { by: "buyer" | "twin"; text: string; time: string };
type Thread = { id: string; subject: string; status: "open" | "closed"; createdAt: string; messages: Message[] };
type BuyerThreads = { id: string; tickets: Thread[] };
type Receipt = { buyer_id: number; ticket_id: number; digest: string };

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid support inventory record");
  return value as Record<string, unknown>;
}
function uuid(value: unknown): string {
  if (typeof value !== "string" || !twinIdPattern.test(value)) throw new Error("Invalid support inventory ID");
  return value.toLowerCase();
}
function instant(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) throw new Error("Invalid support timestamp");
  return value;
}
// Same secret-shaped text policy as the Sage ticket desk. An offline import must
// never silently truncate/redact history, so reject instead and require a reviewed,
// safe export. Error messages and dry-run output never contain conversation content.
function safeText(value: unknown, limit: number, multiline: boolean): string {
  if (typeof value !== "string" || !value.trim() || value.length > limit ||
      (multiline ? /[\u0000-\u0009\u000b-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(value) ||
      /\b(authorization|api[_-]?key|token|secret|password|passwd|cookie)\b\s*[:=]\s*\S+/i.test(value) ||
      /\bbearer\s+[A-Za-z0-9._~+/=-]{12,}/i.test(value) ||
      /\b[a-z]{2,6}_[A-Za-z0-9_-]{16,}\b|\bsk-[A-Za-z0-9_-]{16,}\b|[A-Za-z0-9_\-+/=]{40,}/i.test(value))
    throw new Error("Support text requires review for length, invalid characters or sensitive values");
  return value;
}
function parse(input: unknown): BuyerThreads[] {
  const doc = record(input);
  if (!Array.isArray(doc.buyers)) throw new Error("Support inventory must contain buyers");
  const buyers = new Set<string>();
  return doc.buyers.map((raw: unknown): BuyerThreads => {
    const row = record(raw), id = uuid(row.id);
    if (buyers.has(id)) throw new Error("Duplicate buyer ID in support inventory");
    buyers.add(id);
    if (!Array.isArray(row.tickets) || row.tickets.length > 12) throw new Error("Invalid support ticket collection");
    const ids = new Set<string>();
    const tickets = row.tickets.map((raw: unknown): Thread => {
      const t = record(raw), ticketId = uuid(t.id);
      if (ids.has(ticketId)) throw new Error("Duplicate ticket ID for Twin buyer");
      ids.add(ticketId);
      if (t.status !== "open" && t.status !== "closed") throw new Error("Invalid Twin support status");
      if (!Array.isArray(t.messages) || !t.messages.length || t.messages.length > 15) throw new Error("Invalid support messages");
      const messages = t.messages.map((raw: unknown): Message => {
        const m = record(raw);
        if (m.by !== "buyer" && m.by !== "twin") throw new Error("Invalid support message actor");
        return { by: m.by, text: safeText(m.text, 750, true), time: instant(m.time) };
      });
      if (messages[0].by !== "buyer") throw new Error("Support history must begin with its buyer's message");
      return { id: ticketId, subject: safeText(t.subject, 100, false), status: t.status,
        createdAt: instant(t.createdAt), messages };
    });
    return { id, tickets };
  });
}

const hasTable = (d: Database, table: string) =>
  !!d.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
const digest = (thread: Thread) => createHash("sha256").update(JSON.stringify(thread)).digest("hex");
const messageId = (index: number) => "twin-import:" + (index + 1);
const actor = (by: Message["by"]) => by === "buyer" ? "agency" : "support";
const actorName = (by: Message["by"]) => by === "buyer" ? "Buyer" : "Twin";

function resolve(d: Database, portalId: string): number {
  if (!hasTable(d, "twin_portal_setups")) throw new Error("Support history requires reviewed stable buyer mappings");
  const links = d.query(`SELECT buyer_id,portal_buyer_id FROM twin_portal_setups WHERE portal_buyer_id=? COLLATE NOCASE`).all(portalId) as
    { buyer_id: number; portal_buyer_id: string }[];
  if (links.length !== 1 || !twinIdPattern.test(links[0].portal_buyer_id)) throw new Error("Support history has an unlinked or ambiguous Twin buyer");
  const id = links[0].buyer_id;
  if (!Number.isSafeInteger(id) || id <= 0 ||
      (d.query("SELECT count(*) AS n FROM twin_portal_setups WHERE buyer_id=?").get(id) as { n: number }).n !== 1 ||
      !d.query("SELECT 1 FROM buyers WHERE id=? AND revoked_at IS NULL AND demo=0").get(id))
    throw new Error("Support history has an inactive or ambiguous Sage buyer");
  return id;
}

// These are the existing ticket desk tables, independent of the live app module
// so the offline import can operate on an explicitly supplied SQLite connection.
function ensure(d: Database) {
  d.exec(`CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, buyer_id INTEGER NOT NULL, app_id TEXT NOT NULL, subject TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open', context TEXT NOT NULL DEFAULT '{}', from_name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'app', UNIQUE (buyer_id, app_id));
    CREATE INDEX IF NOT EXISTS tickets_status ON tickets (status, updated_at);
    CREATE TABLE IF NOT EXISTS ticket_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id INTEGER NOT NULL, author TEXT NOT NULL, author_name TEXT NOT NULL DEFAULT '',
      app_msg_id TEXT, body TEXT NOT NULL, at TEXT NOT NULL, file_type TEXT, file_name TEXT, file BLOB,
      UNIQUE (ticket_id, app_msg_id));
    CREATE TABLE IF NOT EXISTS ticket_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, buyer_id INTEGER NOT NULL, ticket_id INTEGER NOT NULL, message_id INTEGER, at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS ticket_events_buyer ON ticket_events (buyer_id, id);
    CREATE TABLE IF NOT EXISTS twin_support_imports (
      portal_id TEXT COLLATE NOCASE NOT NULL, source_ticket_id TEXT COLLATE NOCASE NOT NULL, buyer_id INTEGER NOT NULL,
      ticket_id INTEGER NOT NULL UNIQUE, digest TEXT NOT NULL, PRIMARY KEY(portal_id,source_ticket_id));`);
  if (!d.query("SELECT 1 FROM pragma_table_info('tickets') WHERE name='source'").get())
    d.exec("ALTER TABLE tickets ADD COLUMN source TEXT NOT NULL DEFAULT 'app'");
}

function verifyReceipt(d: Database, receipt: Receipt, buyerId: number, thread: Thread) {
  if (receipt.buyer_id !== buyerId || receipt.digest !== digest(thread) ||
      !hasTable(d, "tickets") || !hasTable(d, "ticket_messages"))
    throw new Error("Support history conflicts with an earlier import");
  const ticket = d.query("SELECT buyer_id,app_id,subject,created_at,source FROM tickets WHERE id=?").get(receipt.ticket_id) as
    { buyer_id: number; app_id: string; subject: string; created_at: string; source: string } | null;
  if (!ticket || ticket.buyer_id !== buyerId || ticket.app_id !== thread.id ||
      ticket.subject !== thread.subject || ticket.created_at !== thread.createdAt || ticket.source !== "portal")
    throw new Error("An earlier imported support ticket is missing or changed");
  // Local status changes and new native replies are intentional, but receipt
  // history must still match. A retry cannot overwrite, delete or duplicate them.
  const rows = d.query(`SELECT author,author_name,app_msg_id,body,at,file_type,file_name,(file IS NOT NULL) AS attached
    FROM ticket_messages WHERE ticket_id=? AND app_msg_id LIKE 'twin-import:%' ORDER BY id`).all(receipt.ticket_id) as
    { author: string; author_name: string; app_msg_id: string; body: string; at: string; file_type: string | null; file_name: string | null; attached: number }[];
  if (rows.length !== thread.messages.length || !rows.every((m, i) => {
    const original = thread.messages[i];
    return m.author === actor(original.by) && m.author_name === actorName(original.by) && m.app_msg_id === messageId(i) &&
      m.body === original.text && m.at === original.time && m.file_type === null && m.file_name === null && !m.attached;
  })) throw new Error("Earlier imported support messages are missing or changed");
}

export function importSupportHistory(d: Database, input: unknown, apply = false) {
  const buyers = parse(input);
  const run = () => {
    const pending: { portalId: string; buyerId: number; thread: Thread }[] = [];
    let unchangedTickets = 0, messages = 0, tickets = 0;
    for (const buyer of buyers) {
      // An empty exported history has nothing to place in Sage.
      if (!buyer.tickets.length) continue;
      const buyerId = resolve(d, buyer.id);
      for (const thread of buyer.tickets) {
        tickets++;
        messages += thread.messages.length;
        const receipt = hasTable(d, "twin_support_imports") ? d.query(
          "SELECT buyer_id,ticket_id,digest FROM twin_support_imports WHERE portal_id=? AND source_ticket_id=?"
        ).get(buyer.id, thread.id) as Receipt | null : null;
        if (receipt) {
          verifyReceipt(d, receipt, buyerId, thread);
          unchangedTickets++;
          continue;
        }
        if (hasTable(d, "tickets") && d.query("SELECT 1 FROM tickets WHERE buyer_id=? AND app_id=? COLLATE NOCASE").get(buyerId, thread.id))
          throw new Error("Support ticket ID collides with existing Sage history");
        pending.push({ portalId: buyer.id, buyerId, thread });
      }
    }
    const newMessages = pending.reduce((n, entry) => n + entry.thread.messages.length, 0);
    if (apply && pending.length) {
      ensure(d);
      for (const { portalId, buyerId, thread } of pending) {
        // v37 does not store an updatedAt field or status-transition timestamp.
        // Derive the latest visible activity without inventing a transition time.
        const updatedAt = [thread.createdAt, ...thread.messages.map(m => m.time)].sort().at(-1)!;
        const r = d.query(`INSERT INTO tickets(buyer_id,app_id,subject,status,from_name,created_at,updated_at,source)
          VALUES (?,?,?,?,?,?,?,'portal')`).run(buyerId, thread.id, thread.subject, thread.status, "Buyer", thread.createdAt, updatedAt);
        const id = Number(r.lastInsertRowid);
        const insert = d.query("INSERT INTO ticket_messages(ticket_id,author,author_name,app_msg_id,body,at) VALUES(?,?,?,?,?,?)");
        thread.messages.forEach((m, i) => insert.run(id, actor(m.by), actorName(m.by), messageId(i), m.text, m.time));
        d.query("INSERT INTO twin_support_imports(portal_id,source_ticket_id,buyer_id,ticket_id,digest) VALUES(?,?,?,?,?)")
          .run(portalId, thread.id, buyerId, id, digest(thread));
      }
    }
    return { buyers: buyers.length, tickets, messages, newTickets: pending.length, newMessages, unchangedTickets,
      appliedTickets: apply ? pending.length : 0, appliedMessages: apply ? newMessages : 0 };
  };
  const transaction = d.transaction(run);
  return apply ? transaction.immediate() : transaction.deferred();
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    if (args.length < 2 || args.length > 3 || (args.length === 3 && args[2] !== "--apply"))
      throw new Error("Usage: bun support-import.ts <existing-site.db> <support.json> [--apply]");
    const apply = args[2] === "--apply";
    let inventory: unknown;
    try { inventory = JSON.parse(readFileSync(args[1], "utf8")); } catch { throw new Error("Support inventory must be a readable JSON document"); }
    const db = new Database(args[0], { readonly: !apply, readwrite: apply, create: false, strict: true });
    try {
      db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON");
      console.log(JSON.stringify(importSupportHistory(db, inventory, apply), null, 2));
    } finally { db.close(); }
  } catch (e) {
    console.error(e instanceof Error ? e.message : "Support history import failed");
    process.exitCode = 1;
  }
}
