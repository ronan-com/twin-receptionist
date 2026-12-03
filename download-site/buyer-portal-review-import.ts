// Explicit offline identity review. No invitation redemption, new buyer/mapping, mail or network.
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { inspectReviewedTwinAccess, recordReviewedTwinAccess, type ReviewedTwinAccess } from "./buyer-portal-eligibility";
import { twinIdPattern } from "./launch-reconcile";

type Decision = ReviewedTwinAccess & { expectedRevision: number; buyerFingerprint: string };
const obj = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid review manifest");
  return value as Record<string, unknown>;
};
const mailbox = (value: string) => value.length <= 200 &&
  /^[^\s@,;:<>"()\[\]\\\x00-\x1f\x7f]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(value);

function parse(input: unknown): Decision[] {
  const doc = obj(input);
  if (!Array.isArray(doc.decisions)) throw new Error("Review manifest must contain decisions");
  const buyers = new Set<number>(), twins = new Set<string>(), subjects = new Set<string>();
  return doc.decisions.map((raw: unknown): Decision => {
    const v = obj(raw);
    if (typeof v.buyerId !== "number" || !Number.isSafeInteger(v.buyerId) || v.buyerId < 1 ||
      typeof v.twinId !== "string" || !twinIdPattern.test(v.twinId) ||
      typeof v.buyerFingerprint !== "string" || !/^[a-f0-9]{64}$/.test(v.buyerFingerprint) ||
      typeof v.expectedRevision !== "number" || !Number.isSafeInteger(v.expectedRevision) || v.expectedRevision < 0)
      throw new Error("Invalid reviewed ID, fingerprint or expected revision");
    if (buyers.has(v.buyerId) || twins.has(v.twinId.toLowerCase())) throw new Error("Duplicate reviewed buyer");
    buyers.add(v.buyerId); twins.add(v.twinId.toLowerCase());
    const base = { buyerId: v.buyerId, twinId: v.twinId, buyerFingerprint: v.buyerFingerprint, expectedRevision: v.expectedRevision };
    if (v.state === "withheld") {
      if ("subject" in v || "email" in v) throw new Error("Withheld decisions must not contain an account");
      return { ...base, state: "withheld" };
    }
    if (v.state !== "accepted" || typeof v.subject !== "string" || !v.subject || v.subject !== v.subject.trim() ||
      v.subject.length > 256 || /[\x00-\x1f\x7f]/.test(v.subject) || typeof v.email !== "string" || !mailbox(v.email.trim().toLowerCase()))
      throw new Error("Invalid reviewed invitation state or account");
    if (subjects.has(v.subject)) throw new Error("Duplicate reviewed account subject");
    subjects.add(v.subject);
    return { ...base, state: "accepted", subject: v.subject, email: v.email.trim().toLowerCase() };
  });
}

/** Dry run validates the entire manifest without writes; apply performs identical checks inside one immediate transaction. */
export function importReviewedTwinAccess(d: Database, input: unknown, apply = false) {
  const decisions = parse(input);
  const run = () => {
    const changes: Decision[] = [];
    let unchanged = 0, accepted = 0, withheld = 0;
    for (const decision of decisions) {
      if (!d.query("SELECT 1 FROM buyers WHERE id=? AND code_hash=?").get(decision.buyerId, Buffer.from(decision.buyerFingerprint, "hex")))
        throw new Error("The reviewed buyer identity no longer matches");
      const current = inspectReviewedTwinAccess(d, decision);
      // Allow an exact already-applied transition (one revision ahead) without
      // mutation. Never allow a stale manifest to regrant after withdrawal.
      if (current.revision !== decision.expectedRevision &&
          !(current.unchanged && current.revision - 1 === decision.expectedRevision))
        throw new Error("Stale review revision; reconcile and review again");
      if (current.unchanged) unchanged++;
      else {
        changes.push(decision);
        if (decision.state === "accepted") accepted++;
        else withheld++;
      }
    }
    if (apply) for (const decision of changes) recordReviewedTwinAccess(decision, d);
    return { decisions: decisions.length, accepted, withheld, unchanged, applied: apply ? changes.length : 0 };
  };
  const transaction = d.transaction(run);
  return apply ? transaction.immediate() : transaction.deferred();
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    if (args.length < 2 || args.length > 3 || (args.length === 3 && args[2] !== "--apply"))
      throw new Error("Usage: bun buyer-portal-review-import.ts <existing-site.db> <review.json> [--apply]");
    const apply = args[2] === "--apply";
    let manifest: unknown;
    try { manifest = JSON.parse(readFileSync(args[1], "utf8")); } catch { throw new Error("Review manifest must be readable JSON"); }
    const d = new Database(args[0], { readonly: !apply, readwrite: apply, create: false, strict: true });
    try {
      d.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON");
      console.log(JSON.stringify(importReviewedTwinAccess(d, manifest, apply), null, 2));
    } finally { d.close(); }
  } catch (e) {
    // SQLite and OS errors may contain paths or unexpected details. Do not print them.
    const safe = e instanceof Error && /^(Usage:|Review manifest must|Invalid review|Invalid reviewed|Duplicate reviewed|Withheld decisions|The reviewed buyer identity|An exact unambiguous|Unrecognised invitation state|The reviewed account must|The reviewed account mailbox|Resolve the conflicting|The reviewed workspace or|Withdraw the previous|Review revision cannot|Stale review revision)/.test(e.message);
    console.error(safe ? (e as Error).message : "Review import failed; inspect the authorized staging database privately.");
    process.exitCode = 1;
  }
}
