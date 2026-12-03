// These tables are used only by the feature-flagged admin routes.
import { db, sha256 } from "./lib";

const cost = { algorithm: "argon2id", memoryCost: 65536, timeCost: 2 } as const;
// Same Argon2 parameters and digest length as a personal password. Its result is never accepted.
const dummy = "$argon2id$v=19$m=65536,t=2,p=1$MDEyMzQ1Njc4OWFiY2RlZg$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

let initialized = false;
export function operatorTables() {
  if (initialized) return;
  db().exec(`CREATE TABLE IF NOT EXISTS admin_operator_passwords (
    email TEXT PRIMARY KEY, password_hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS admin_operator_sessions (
    id_hash BLOB PRIMARY KEY REFERENCES admin_sessions(id_hash) ON DELETE CASCADE, via_link INTEGER NOT NULL
  )`);
  initialized = true;
}

export function personalHash(email: string): string | null {
  operatorTables();
  const row = db().query("SELECT password_hash FROM admin_operator_passwords WHERE email = ?").get(email) as {password_hash: string} | null;
  return row?.password_hash ?? null;
}

export async function verifyOperator(password: string, personal: string | null, shared: string,
  verify = (value: string, hash: string) => Bun.password.verify(value, hash)) {
  const limited = password.slice(0, 200);
  const own = await verify(limited, personal ?? dummy).catch(() => false);
  const legacy = shared ? await verify(limited, shared).catch(() => false) : false;
  return personal !== null ? own && password.length <= 200 : legacy;
}

export function markVerifiedSession(sid: string, fromLink: boolean) {
  operatorTables();
  db().query("INSERT INTO admin_operator_sessions (id_hash, via_link) VALUES (?, ?)").run(sha256(sid), Number(fromLink));
}

// Sessions created while the feature was off have no individual proof.
export function verifiedSession(sid: string) {
  operatorTables();
  return !!db().query("SELECT 1 FROM admin_operator_sessions WHERE id_hash = ?").get(sha256(sid));
}

export function canSetPassword(sid: string, email: string) {
  operatorTables();
  return !!db().query(`SELECT 1 FROM admin_operator_sessions l JOIN admin_sessions s USING (id_hash)
    WHERE l.id_hash = ? AND l.via_link = 1 AND lower(trim(s.email)) = ? AND s.expires_at > ?`)
    .get(sha256(sid), email, new Date().toISOString());
}

export async function setPersonalPassword(sid: string, email: string, password: string, shared: string) {
  if (!canSetPassword(sid, email)) return false;
  if (typeof password !== "string" || password.length < 12 || password.length > 200) return false;
  if (shared && await Bun.password.verify(password, shared).catch(() => false)) return false;
  const hash = await Bun.password.hash(password, cost);
  return db().transaction(() => {
    // Another recovery or logout may have ended this session during hashing.
    if (!canSetPassword(sid, email)) return false;
    db().query(`INSERT INTO admin_operator_passwords (email, password_hash) VALUES (?, ?)
      ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash`).run(email, hash);
    db().query("DELETE FROM admin_sessions WHERE lower(trim(email)) = ? AND id_hash <> ?").run(email, sha256(sid));
    db().query("UPDATE admin_operator_sessions SET via_link = 0 WHERE id_hash = ?").run(sha256(sid));
    return true;
  }).immediate();
}
