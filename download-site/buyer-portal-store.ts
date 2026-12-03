// Portal credentials live alongside the installer. No existing session, setup code or sync token is repurposed.
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { CODE_RE, db, sha256, type Buyer } from "./lib";
import { portalBuyerEligible } from "./buyer-portal-eligibility";
import { siteKey } from "./store";
import { callToken } from "./sync";

export const nonce = () => randomBytes(32).toString("base64url");
export const noncePattern = /^[A-Za-z0-9_-]{43}$/;
export const normalizeEmail = (s: string) => s.trim().toLowerCase();
// One mailbox only: the mailer's `to` field also accepts address lists and RFC groups.
export const validPortalEmail = (s: string) => s.length <= 200 &&
  /^[^\s@,;:<>"()\[\]\\\x00-\x1f\x7f]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(s);
const mac = (key: Buffer | string, message: string) => createHmac("sha256", key).update(message).digest("base64url");
const keyed = (purpose: string, value: string) => mac(siteKey(), `buyer-portal:v1:${purpose}\n${value}`);
export const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
export const sessionSeconds = 8 * 3600;
const active = "revoked_at IS NULL AND demo = 0";
let initialized: ReturnType<typeof db> | undefined;
let nextPurge = 0;

export function preparePortal() {
  const d = db();
  if (initialized === d) return;
  d.exec(`
    CREATE TABLE IF NOT EXISTS buyer_portal_codes (
      browser_hash BLOB PRIMARY KEY, buyer_id INTEGER REFERENCES buyers(id) ON DELETE CASCADE,
      email TEXT NOT NULL, code_mac TEXT NOT NULL, expires INTEGER NOT NULL, tries INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS buyer_portal_sessions (
      session_hash BLOB PRIMARY KEY, buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
      email TEXT NOT NULL, expires INTEGER NOT NULL, intent_origin TEXT, intent_expires INTEGER
    );
    CREATE TABLE IF NOT EXISTS buyer_portal_handoffs (
      ticket_hash BLOB PRIMARY KEY, session_hash BLOB NOT NULL REFERENCES buyer_portal_sessions(session_hash) ON DELETE CASCADE,
      audience TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS buyer_portal_limits (
      bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS buyer_portal_access_changed AFTER UPDATE OF revoked_at, email, demo ON buyers
    WHEN OLD.revoked_at IS NOT NEW.revoked_at OR OLD.email IS NOT NEW.email OR OLD.demo IS NOT NEW.demo BEGIN
      DELETE FROM buyer_portal_sessions WHERE buyer_id = NEW.id;
      DELETE FROM buyer_portal_codes WHERE buyer_id = NEW.id;
    END;
    -- Renewal rotates the setup code and its fingerprint without replacing the buyer.
    -- This separate trigger also upgrades databases that already have the older trigger.
    CREATE TRIGGER IF NOT EXISTS buyer_portal_invite_renewed AFTER UPDATE OF code_hash ON buyers
    WHEN OLD.code_hash IS NOT NEW.code_hash BEGIN
      DELETE FROM buyer_portal_sessions WHERE buyer_id = NEW.id;
      DELETE FROM buyer_portal_codes WHERE buyer_id = NEW.id;
    END;
  `);
  initialized = d;
  nextPurge = 0;
}

export function purgeExpired() {
  const at = Date.now(), d = db();
  if (at < nextPurge) return;
  nextPurge = at + 60_000;
  for (const table of ["buyer_portal_codes", "buyer_portal_sessions", "buyer_portal_handoffs", "buyer_portal_limits"])
    d.query(`DELETE FROM ${table} WHERE expires <= ?`).run(at);
}

export function withinLimit(purpose: string, value: string, max: number, windowMs: number) {
  const key = keyed("limit-" + purpose, value);
  const at = Date.now();
  return db().query(`INSERT INTO buyer_portal_limits VALUES (?, 1, ?)
    ON CONFLICT(bucket) DO UPDATE SET hits = CASE WHEN expires <= ? THEN 1 ELSE hits + 1 END,
      expires = CASE WHEN expires <= ? THEN excluded.expires ELSE expires END
    WHERE expires <= ? OR hits < ?`).run(key, at + windowMs, at, at, at, max).changes === 1;
}

// A selector only narrows the mailbox lookup. It grants no authentication, carries no setup code,
// and is tied to the original row's random code even if SQLite later reuses the numeric ID.
export function buyerPortalInvitePath(b: Buyer) {
  return `/buyer/invite/${b.id}.${keyed("invite", b.id + "\n" + b.code)}`;
}

export function buyerForEmail(email: string, invite: string): Buyer | null {
  if (!validPortalEmail(email)) return null;
  if (invite) {
    const m = /^([1-9]\d{0,14})\.([A-Za-z0-9_-]{43})$/.exec(invite);
    if (!m) return null;
    const b = db().query(`SELECT * FROM buyers WHERE id = ? AND ${active}`).get(Number(m[1])) as Buyer | null;
    return b && portalBuyerEligible(b.id) && same(buyerPortalInvitePath(b), "/buyer/invite/" + invite) && normalizeEmail(b.email) === email ? b : null;
  }
  const rows = db().query(`SELECT * FROM buyers WHERE lower(trim(email)) = ? AND ${active} LIMIT 2`).all(email) as Buyer[];
  return rows.length === 1 && portalBuyerEligible(rows[0].id) ? rows[0] : null;
}

export function issueCode(browser: string, email: string, invite: string) {
  const code = String(randomInt(100_000_000)).padStart(8, "0");
  const digest = keyed("code", browser + "\n" + code);
  // A concurrent withdrawal must delete this challenge or precede the eligibility check.
  return db().transaction(() => {
    const buyer = buyerForEmail(email, invite);
    db().query(`INSERT OR REPLACE INTO buyer_portal_codes (browser_hash,buyer_id,email,code_mac,expires,tries)
      VALUES (?, ?, ?, ?, ?, 5)`).run(sha256(browser), buyer?.id ?? null, buyer ? email : "", digest, Date.now() + 600_000);
    return buyer ? code : null;
  }).immediate();
}

export function verifyCode(browser: string, candidate: string) {
  const browserHash = sha256(browser);
  return db().transaction(() => {
    const row = db().query(`UPDATE buyer_portal_codes SET tries = tries - 1
      WHERE browser_hash = ? AND tries > 0 AND expires > ? RETURNING buyer_id,email,code_mac`)
      .get(browserHash, Date.now()) as { buyer_id: number | null; email: string; code_mac: string } | null;
    if (!row || !same(row.code_mac, keyed("code", browser + "\n" + candidate)) || row.buyer_id == null) return null;
    db().query("DELETE FROM buyer_portal_codes WHERE browser_hash = ?").run(browserHash);
    const b = db().query(`SELECT id FROM buyers WHERE id = ? AND lower(trim(email)) = ? AND ${active}`).get(row.buyer_id, row.email);
    if (!b || !portalBuyerEligible(row.buyer_id)) return null;
    const sid = nonce();
    db().query("INSERT INTO buyer_portal_sessions (session_hash,buyer_id,email,expires) VALUES (?, ?, ?, ?)")
      .run(sha256(sid), row.buyer_id, row.email, Date.now() + sessionSeconds * 1000);
    return sid;
  }).immediate();
}

export function portalBuyer(sid: string) {
  if (!noncePattern.test(sid)) return null;
  const b = db().query(`SELECT b.* FROM buyer_portal_sessions s JOIN buyers b ON b.id = s.buyer_id
    WHERE session_hash = ? AND s.expires > ? AND lower(trim(b.email)) = s.email AND ${active}`)
    .get(sha256(sid), Date.now()) as Buyer | null;
  return b && portalBuyerEligible(b.id) ? b : null;
}

export function signOut(sid: string) {
  db().query("DELETE FROM buyer_portal_sessions WHERE session_hash = ?").run(sha256(sid));
}

export function rememberIntent(sid: string, aud: string | null) {
  db().query("UPDATE buyer_portal_sessions SET intent_origin = ?, intent_expires = ? WHERE session_hash = ?")
    .run(aud, aud ? Date.now() + 120_000 : null, sha256(sid));
}

export const capabilityMac = (key: string, challenge: string, aud: string) => mac(key, `buyer-portal:v1:capability\n${challenge}\n${aud}`);
const signature = (key: string, payload: string) => mac(key, `buyer-portal:v1:handoff\n${payload}`);

export function issueHandoff(sid: string, b: Buyer, aud: string, challenge: string) {
  const key = callToken(b.id);
  if (!key || !noncePattern.test(challenge) || !CODE_RE.test(b.code)) return null;
  return db().transaction(() => {
    const at = Date.now(), iat = Math.floor(at / 1000);
    const consumed = db().query(`UPDATE buyer_portal_sessions SET intent_origin = NULL, intent_expires = NULL
      WHERE session_hash = ? AND buyer_id = ? AND expires > ? AND intent_origin = ? AND intent_expires > ?`)
      .run(sha256(sid), b.id, at, aud, at).changes;
    if (!consumed) return null;
    const exp = iat + 60;
    const payload = Buffer.from(JSON.stringify({ v: 1, aud, buyerId: String(b.id), email: normalizeEmail(b.email),
      challenge, jti: nonce(), iat, exp })).toString("base64url");
    const ticket = payload + "." + signature(key, payload);
    db().query("INSERT INTO buyer_portal_handoffs VALUES (?, ?, ?, ?)").run(sha256(ticket), sha256(sid), aud, exp * 1000);
    return ticket;
  }).immediate();
}

export function redeemHandoff(buyerId: number, ticket: string, currentAudience: string) {
  const key = callToken(buyerId);
  const match = /^([A-Za-z0-9_-]{1,2048})\.([A-Za-z0-9_-]{43})$/.exec(ticket);
  if (!key || !portalBuyerEligible(buyerId) || !match || !same(signature(key, match[1]), match[2])) return false;
  const at = Date.now();
  return db().query(`DELETE FROM buyer_portal_handoffs WHERE ticket_hash = ? AND expires > ? AND audience = ?
    AND session_hash IN (SELECT s.session_hash FROM buyer_portal_sessions s JOIN buyers b ON b.id = s.buyer_id
      WHERE s.buyer_id = ? AND s.expires > ? AND lower(trim(b.email)) = s.email AND ${active})`)
    .run(sha256(ticket), at, currentAudience, buyerId, at).changes === 1;
}
