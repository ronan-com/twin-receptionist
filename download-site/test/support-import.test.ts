import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { importSupportHistory } from "../support-import";

const one = "aaaaaaaa-1111-4444-8888-aaaaaaaaaaaa";
const two = "bbbbbbbb-1111-4444-8888-bbbbbbbbbbbb";
const ticket = "cccccccc-1111-4444-8888-cccccccccccc";
const next = "dddddddd-1111-4444-8888-dddddddddddd";
const createdAt = "2026-12-01T00:00:00.001Z";
const first = "2026-12-01T00:00:00.000Z"; // v37 can timestamp the first message just before the ticket
const second = "2026-12-02T00:00:00.000Z";
function fixture() {
  const d = new Database(":memory:");
  d.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE buyers(id INTEGER PRIMARY KEY, revoked_at TEXT, demo INTEGER);
    INSERT INTO buyers VALUES (1,NULL,0),(2,NULL,0),(3,'revoked',0);
    CREATE TABLE twin_portal_setups(portal_buyer_id TEXT PRIMARY KEY,buyer_id INTEGER UNIQUE,created_at TEXT);
    INSERT INTO twin_portal_setups VALUES ('${one.toUpperCase()}',1,'fixture'),('${two}',2,'fixture');`);
  return d;
}
function thread(id = ticket, subject = "Fictional help request") {
  return { id, subject, status: "closed", createdAt,
    messages: [{ by: "buyer", text: "Example request.\nMore information.", time: first },
      { by: "twin", text: "Example reply.", time: second }] };
}
const doc = (...rows: {id: string; tickets: ReturnType<typeof thread>[]}[]) => ({ buyers: rows });
const names = (d: Database) => d.query("SELECT name FROM sqlite_master WHERE name LIKE 'ticket%' OR name='twin_support_imports' ORDER BY name").all();

test("dry run leaves no schema; apply preserves thread UUID, roles, timestamps and status", () => {
  const d = fixture();
  try {
    const input = doc({ id: one, tickets: [thread()] });
    expect(importSupportHistory(d, input)).toEqual({ buyers: 1, tickets: 1, messages: 2, newTickets: 1, newMessages: 2,
      unchangedTickets: 0, appliedTickets: 0, appliedMessages: 0 });
    expect(names(d)).toEqual([]);
    expect(importSupportHistory(d, input, true)).toMatchObject({ appliedTickets: 1, appliedMessages: 2 });
    expect(d.query("SELECT buyer_id, app_id, subject, status, created_at, updated_at, source FROM tickets").get()).toEqual({
      buyer_id: 1, app_id: ticket, subject: "Fictional help request", status: "closed",
      created_at: createdAt, updated_at: second, source: "portal",
    });
    expect(d.query("SELECT author,author_name,app_msg_id,body,at FROM ticket_messages ORDER BY id").all()).toEqual([
      { author: "agency", author_name: "Buyer", app_msg_id: "twin-import:1", body: "Example request.\nMore information.", at: first },
      { author: "support", author_name: "Twin", app_msg_id: "twin-import:2", body: "Example reply.", at: second },
    ]);
    expect(d.query("SELECT * FROM ticket_events").all()).toEqual([]);
    expect(importSupportHistory(d, input, true)).toMatchObject({ unchangedTickets: 1, appliedTickets: 0, appliedMessages: 0 });
  } finally { d.close(); }
});

test("identical history retry preserves local ticket status and new replies; changed history cannot overwrite it", () => {
  const d = fixture();
  try {
    const input = doc({ id: one, tickets: [thread()] });
    importSupportHistory(d, input, true);
    d.exec(`UPDATE tickets SET status='waiting',updated_at='2026-12-03T00:00:00.000Z';
      INSERT INTO ticket_messages(ticket_id,author,body,at) VALUES(1,'support','Local reply','2026-12-03T00:00:00.000Z');`);
    const before = d.query("SELECT * FROM tickets").all(), messages = d.query("SELECT * FROM ticket_messages").all();
    expect(importSupportHistory(d, input, true)).toMatchObject({ unchangedTickets: 1, appliedTickets: 0 });
    const altered = doc({ id: one, tickets: [{ ...thread(), status: "open" }] }, { id: two, tickets: [thread(next)] });
    expect(() => importSupportHistory(d, altered, true)).toThrow("conflicts");
    expect(d.query("SELECT * FROM tickets").all()).toEqual(before);
    expect(d.query("SELECT * FROM ticket_messages").all()).toEqual(messages);
    d.exec("UPDATE ticket_messages SET body='Altered' WHERE app_msg_id='twin-import:1'");
    expect(() => importSupportHistory(d, input)).toThrow("missing or changed");
  } finally { d.close(); }
});

test("one-to-one mapping, source UUID collision and malformed/secret input fail closed", () => {
  const d = fixture();
  try {
    const valid = { id: one, tickets: [thread()] };
    const unlinked = "eeeeeeee-1111-4444-8888-eeeeeeeeeeee";
    const cases = [
      doc(valid, { id: unlinked, tickets: [thread(next)] }),
      doc(valid, { id: one.toUpperCase(), tickets: [] }),
      doc(valid, { id: two, tickets: [thread(next), thread(next.toUpperCase())] }),
      doc(valid, { id: two, tickets: [{ ...thread(next), createdAt: "yesterday" }] }),
      doc(valid, { id: two, tickets: [{ ...thread(next), subject: "password: synthetic-secret" }] }),
      doc(valid, { id: two, tickets: [{ ...thread(next), messages: [{ by: "staff", text: "Example", time: first }] }] }),
    ];
    for (const input of cases) {
      expect(() => importSupportHistory(d, input, true)).toThrow();
      expect(names(d)).toEqual([]);
    }
    d.exec("UPDATE buyers SET demo=1 WHERE id=2");
    expect(() => importSupportHistory(d, doc(valid, {id:two,tickets:[thread(next)]}), true)).toThrow("inactive");
    expect(names(d)).toEqual([]);
    d.exec("UPDATE buyers SET demo=0 WHERE id=2");
    importSupportHistory(d, doc({ id: two, tickets: [thread()] }), true); // same UUID in different scope
    expect(importSupportHistory(d, doc(valid), true)).toMatchObject({ appliedTickets: 1 });
    expect(d.query("SELECT buyer_id,app_id FROM tickets ORDER BY buyer_id").all()).toEqual([
      { buyer_id: 1, app_id: ticket }, { buyer_id: 2, app_id: ticket },
    ]);
    d.query("INSERT INTO tickets(buyer_id,app_id,subject,created_at,updated_at,source) VALUES(?,?,?,?,?,'app')")
      .run(1,next,"Existing native ticket",createdAt,createdAt);
    expect(() => importSupportHistory(d, doc({id:one,tickets:[thread(next)]}), true)).toThrow("collides");
  } finally { d.close(); }
});

test("legacy link case collisions and late database failures leave the entire batch unchanged", () => {
  const d = fixture();
  try {
    d.query("INSERT INTO twin_portal_setups VALUES(?,3,'fixture')").run(one);
    expect(() => importSupportHistory(d, doc({id:one,tickets:[thread()]}), true)).toThrow("ambiguous");
    expect(names(d)).toEqual([]);
    d.query("DELETE FROM twin_portal_setups WHERE buyer_id=3").run();
    importSupportHistory(d, doc({id:one,tickets:[thread()]}), true);
    d.exec(`CREATE TEMP TRIGGER fail_support_message BEFORE INSERT ON ticket_messages
      WHEN NEW.body='Example reply.' BEGIN SELECT RAISE(ABORT,'fixture rollback'); END`);
    const before = d.query("SELECT * FROM tickets").all(), messages = d.query("SELECT * FROM ticket_messages").all();
    expect(() => importSupportHistory(d, doc({id:two,tickets:[thread(next)]}), true)).toThrow();
    expect(d.query("SELECT * FROM tickets").all()).toEqual(before);
    expect(d.query("SELECT * FROM ticket_messages").all()).toEqual(messages);
    expect(d.query("SELECT COUNT(*) AS n FROM twin_support_imports").get()).toEqual({n:1});
  } finally { d.close(); }
});
