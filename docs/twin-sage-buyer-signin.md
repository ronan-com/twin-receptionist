# Buyer sign-in on Sage

Stage 2 has separate switches on Sage and on each independently hosted agency. Both default to off. Sage can admit one installation on the existing shared installer database. Use the single-agency pilot procedure below. Setting `UNIFIED_BUYER_PORTAL=1` **on Sage** opens the portal to every eligible buyer on that service.

## Buyer journey

1. For an eligible buyer with a supported mailbox, an unfinished installation and a configured site mail sender, the admin creation screen, invitation card, email preview and email sender use the same signed invitation on the canonical Sage origin. Completed installations keep their existing owner-login invitation. This signed selector identifies the original installer row and still requires an email code. It carries no private wizard code. A buyer can also use `/buyer` with an email that identifies exactly one active, non-demo row. Ambiguous addresses require the individual invitation. Opening a different buyer's invitation in a signed-in portal asks the visitor to sign out.
2. Sage emails an eight-digit code that expires in ten minutes and allows five guesses in the requesting browser. Code requests for eligible, missing, ambiguous and excluded addresses return the same form without waiting for SMTP. In fifteen minutes one browser can request three codes across all addresses. Further requests from that browser return the same form and preserve its last code. A source IP gets twenty requests across browsers and fifty verification attempts. A busy shared network can hit the IP cap. Rotating IPs and cookies can still generate nuisance mail. The limits, keyed code digests and opaque session hashes live in installer SQLite. A verified Sage session lasts at most eight hours. Sign-out, revocation, withdrawal of a reviewed identity and a recorded mailbox change invalidate its session.
3. The authenticated home reads the assigned agency name, website, domain and current wizard step or install phase for that buyer. Pending work remains visible. **Continue setup** opens the original private wizard. Once the install has a dashboard address, **Open agency dashboard** becomes the primary action. The portal reads existing progress and uses the same buyer ID. It never provisions another agency on sign-in.
4. Sage checks the completed installation's configured HTTPS origin when the buyer clicks. A compatible app answers a fresh random challenge with a keyed proof. The probe pins a public IPv4 or IPv6 address for the connection, verifies TLS for the original hostname, sends no credential and follows no redirects. An old build's unauthenticated 401, missing route or HTML fallback sends the browser to the installation's ordinary `/login`. The old app handles any session already open in that browser. Missing installer keys take the ordinary login path. An unreachable host gives the buyer a direct login option. A bad cryptographic proof blocks the handoff.

Existing setup invitations, custom setup hosts, agency passwords, first-login tokens and recovery routes retain their existing entry points. A buyer portal session is scoped to the Sage host. The central portal is reached on Sage's canonical host.

An operator-confirmed invitation renewal replaces the unfinished agency’s private installer code, including its signed buyer-portal selector, without creating another buyer or resetting the setup. Renewal invalidates outstanding portal codes and sessions; the previous selector cannot issue a new code. The replacement expires after 14 days unless installation finishes. An expired unfinished link cannot request or verify a portal code, display the buyer’s setup, or be sent again until renewed. Unrenewed legacy invitations and completed agencies retain their existing access policy. Renewal itself does not send email.

## How the dashboard handoff works

| Step | Proof and decision |
| --- | --- |
| Open | A same-origin, CSRF-protected dashboard POST records a short intent for this verified session and the origin of this buyer's installation. |
| Bind the browser | The app at its configured `PUBLIC_URL` sets a short-lived, secure, host-only verifier cookie. It redirects to the Sage origin from its installed `SUPPORT_SYNC_URL` with its audience and a browser challenge. |
| Issue | Sage checks the current session, buyer, completed install address and intent. It consumes the intent and signs a ticket containing the version, exact audience, stable Sage buyer ID, verified mailbox, challenge, random ticket ID, issue time and expiry. The ticket lasts at most sixty seconds. |
| Return | The ticket travels in a URL fragment. A small agency page clears the fragment from browser history and submits the ticket by same-origin POST. This makes the browser's existing agency session cookie visible for the identity check. |
| Redeem | The app checks the signature, time, audience and browser proof. It submits the ticket to the installed Sage origin using this app's outbound sync credential. Sage atomically consumes the stored ticket digest and checks the buyer, session and installation. An outage fails closed. |
| Open owner session | The app serializes pairing, unlinking and session issuance. It requires a current, non-support owner with the verified email in the sole real, active agency. It compares the actual browser session and any persisted buyer/owner binding. A different owner, staff member, client or support/view-as session gets no owner session. A matching existing owner keeps their session. A first visit from a signed-out browser pairs directly and receives a tagged fifteen-minute native owner session. |

The installer already makes separate, per-installation credentials. Sage can derive that buyer's `SUPPORT_CALL_TOKEN` from its existing site key and installation metadata. The app has its own copy. Versioned, purpose-specific HMAC inputs separate capability proofs from handoff signatures. The separate `SUPPORT_SYNC_TOKEN` goes only from that app to its configured Sage origin, where its hash identifies the buyer. A signature alone cannot mint a session. Redemption also requires a live ticket minted for that buyer and a matching local owner. The flow calls neither a support-login API nor AppDeploy. Support access and heartbeat sharing retain their existing owner controls.

### Unlinking, ownership and revocation

In the agency dashboard, open **Settings → Account → Manage buyer portal sign-in**. **Unlink** retains a disabled binding and ends portal-issued agency sessions. **Re-pair** authorizes the current owner's account and email for the next verified visit. Changing the pairing invalidates earlier browser challenges. Both actions require the agency owner's actual session and a same-origin POST. Deleting an owner does not remove the binding and silently grant the address to a replacement user.

Two owners with different email addresses can keep their native accounts. The first verified visit pairs the matching local owner by user ID and case-insensitive mailbox. A browser signed in as the other owner must sign out first. After pairing, only that bound owner and Sage buyer ID can use the handoff. Duplicate local accounts with the same case-insensitive mailbox block the handoff and portal-issued sessions until resolved. A native owner can explicitly re-pair to their own account.

For a transfer, first withdraw the old buyer's Sage portal access, then unlink locally. Reconcile the original buyer ID, authoritative mailbox and agency owner before re-pairing from the successor's legitimate native session. Verify access with both identities. **Continue setup** grants access to the original private wizard even if agency dashboard handoff is disabled. Its legacy password recovery targets the earliest owner of the earliest real agency. On a multi-owner installation, confirm the buyer is authorized for that recovery account as well as the named dashboard account. During a transfer, account separately for anyone who already holds a wizard link, first-login link, reset link, native session or provider access.

**Revocation on Sage stops new handoffs immediately.** The agency checks its own binding and membership on each authenticated request. A handoff already approved by Sage can provide agency access for up to **15 minutes from ticket issue**. Local unlink deletes portal-issued sessions and invalidates in-flight challenges immediately. The time limit applies to the portal-issued cookie. Native sessions, recovery grants and owner actions already completed have their own lifetimes.

## AppDeploy invitation and login continuity

The existing `twin_portal_setups` mapping links a Twin workspace ID to a Sage buyer ID. The installer bridge can create this mapping **before** the Twin invitation has been accepted. Native sign-in withholds mapped buyers until an authorized migration can attest to the account.

The trusted, local integration point is `recordReviewedTwinAccess` in `download-site/buyer-portal-eligibility.ts`. An importer must supply the existing stable ID pair. For an accepted account it must also supply the authoritative identity subject and verified mailbox. The write checks the existing mapping, active Sage buyer and normalized mailbox and enforces subject uniqueness. Repeating the same decision is idempotent. A withheld decision clears the acceptance and invalidates outstanding local portal credentials. Withhold first when replacing an identity. Write and retain a withheld decision before retiring any mapping, including one whose invitation was never accepted. There is no public API for writing these decisions.

The reviewed mailbox is also a reservation for mapped Twin workspaces. If another mapped buyer uses the same normalized address, including a pending or inactive workspace, acceptance and current portal access fail closed. Another accepted Twin review's mailbox or account subject cannot be claimed. This does not merge records or alter historical Sage-native duplicate-mailbox behavior. Resolve reservation conflicts against the authoritative inventory before submitting a fresh decision; a withheld decision remains possible.

For a replacement account, first apply a reviewed **withheld** decision against the original stable mapping. It invalidates local codes, sessions and outstanding grants. Separately verify the intended successor's authoritative account subject, verified mailbox, original setup entitlement and the native agency owner's identity/recovery target. If the mailbox changed in the authoritative system, arrange a separately authorized, staged correction of the existing Sage buyer mailbox and legitimate native agency owner/recovery state; the reviewed importer deliberately does not edit either. Unlink and later re-pair locally through the existing owner's lawful session, following the procedure above. After duplicate email/subject, installer and brand reservations are reconciled, obtain a new inventory revision and a fresh reviewed acceptance for the same original IDs. Never create a replacement Sage row, rewrite a mapping or infer transfer authority from a public business contact address. Inventory held/pending reservations that lack a local mapping still require authoritative reconciliation before cutover.

Before import, obtain an authorized, complete inventory of Twin workspaces, identity subjects, current invitation states, expiry/acceptance history and their existing installer mappings. Reconcile missing or changed records, duplicate emails and stale memberships. A setup receipt, a displayed name and a mailbox match are each insufficient proof of Twin acceptance. Keep pending, expired, revoked, and disputed records on the existing continuity path until their status is resolved. Reconcile Sage-native rows too, before opening access service-wide. An unmapped native row with a unique eligible email can sign in when it falls within the configured Sage scope.

### Offline reviewed identity decisions

After reconciliation and authorized verification of the current authoritative account and invitation state, prepare a private JSON manifest. Each decision uses the **exact stored** Twin ID spelling, the existing Sage buyer ID, the buyer's original 64-character lower-hex `code_hash` fingerprint (not their private setup code), and the current local review revision. Revision is 0 if no review exists, 1 for an existing row in the legacy unversioned table, and otherwise the row's recorded `revision`. Inspect these values only in a private, authorized local staging environment. Example (all values fictional):

```json
{
  "decisions": [
    {
      "buyerId": 42,
      "twinId": "aaaaaaaa-1111-4444-8888-aaaaaaaaaaaa",
      "buyerFingerprint": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expectedRevision": 0,
      "state": "accepted",
      "subject": "synthetic-account",
      "email": "fixture@example.test"
    },
    {
      "buyerId": 43,
      "twinId": "bbbbbbbb-1111-4444-8888-bbbbbbbbbbbb",
      "buyerFingerprint": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "expectedRevision": 0,
      "state": "withheld"
    }
  ]
}
```

From `download-site/` on an authorized isolated copy:

```sh
bun buyer-portal-review-import.ts /path/to/staging/site.db /path/to/private/review.json
bun buyer-portal-review-import.ts /path/to/staging/site.db /path/to/private/review.json --apply
```

The first command opens the existing database read-only and returns aggregate counts only; the second explicitly applies the entire batch in one transaction. Every row must match an active accepted account's mailbox or a withheld decision, the original buyer fingerprint and an exact unambiguous stable mapping. A changed decision invalidates outstanding codes, sessions and cascading grants; unchanged decisions preserve them. A repeated identical manifest is harmless only at its expected or immediately resulting revision. Withdrawing and later re-accepting requires freshly reviewed revisions; replay of an earlier acceptance cannot regrant access. Withhold before replacing an accepted identity, then obtain a fresh current revision and a separate authoritative review. No import sends mail, enables portal flags, activates an AppDeploy invitation or creates a mapping. Review manifests contain private identity data and must not be committed or shared. Never use an older unversioned writer while review migration is active. An operator must reconcile any rejected batch before retrying; do not guess revisions to force a change.

The invitation sender checks portal eligibility on each preview and send. Twin records depend on the reviewed import described above. There is no import of AppDeploy codes, cookies or sessions here. Old invitations may contain a browser fragment on a host controlled by AppDeploy. Their issuer must support continued resolution or an authorized, tested replacement flow. Keep that path operational until tests prove accepted, pending, expired and revoked cases using authoritative data and fresh codes. Record changes to the authoritative account or invitation state during transition and withdraw or refresh local decisions as appropriate.

## Storage and trust boundaries

Sage adds `buyer_portal_codes`, `buyer_portal_sessions`, `buyer_portal_handoffs` and `buyer_portal_limits` when the enabled routes run. Reviewed Twin decisions add `buyer_portal_twin_reviews`. Expiry and revocation apply to these records. The installer can continue reading its existing format. Agency migration **036** adds the singleton `buyer_portal_link` and a default-false marker for portal-issued native sessions. The link table uses row-level security with the server-side database-owner pattern. Existing sessions stay ordinary sessions. No migration regenerates buyer IDs, private codes, sync credentials, password hashes or first-login tokens.

| Threat | Boundary |
| --- | --- |
| Mailbox guessing, enumeration or code reuse | Generic code-request screen, browser and IP limits, per-browser attempts, keyed digest and transactional one-use verification. Anyone controlling an eligible mailbox can act as that buyer. |
| CSRF, session swapping or ticket forwarding | Origin and CSRF checks on Sage browser forms, host-only HttpOnly cookies, an explicit dashboard intent, app browser challenge and a same-origin final POST. Local ownership is checked even with an already-open session. |
| Cross-agency substitution or open redirect | Configured HTTPS origins drive the handoff. Browser-supplied destinations, heartbeat-reported URLs and the public website URL carry no handoff authority. Both credentials are installation-specific. Each party independently checks the audience. |
| Replay or concurrent redemption | A short expiry and a single atomic SQLite consumption allow one winner. A local transaction and pairing generation protect re-pairing and session creation. |
| Holder of a leaked ticket or installer secret | A ticket includes the buyer's email and must be treated as confidential. A ticket alone lacks the bound browser and app backchannel. Protect the site key, both app credentials, SQLite and PostgreSQL. Compromise of Sage or the agency host is outside this trust boundary. |

## Before enabling

- Have Claude run both TypeScript checks, the normal build and regression suites on the ThinkCentre. Include `download-site/test/buyer-portal.test.ts` and `server/buyerPortal.db.test.ts` with a scratch PostgreSQL role that can create and drop the fixture database. The fixtures capture mail in memory and route cross-service requests to local handlers.
- Exercise the old agency code against migration 036 and live synthetic sessions. From the candidate checkout, run `AGENCY_ROLLBACK_BASELINE=/absolute/path/to/old-agency bun test server/buyerPortal.db.test.ts` with a separate, dependency-installed checkout of release 1.0.30 (`7d7b8da`). The fixture runs that checkout's migration runner, reads both cookie types and creates a native session readable by both versions. This case is skipped when the path is unset. Rehearse reverting the actual agency deployment separately.
- In an isolated browser rehearsal, start on the two distinct HTTPS origins behind their intended proxies. Verify canonical Host and Origin handling, SameSite cookies, fragment removal, CSP redirects, SMTP delivery, trusted client IP extraction, DNS pinning and TLS hostname validation. Ensure clocks agree and proxies, analytics and request-body logging do not capture tickets, codes, cookies or private links.
- Test signed-out, already-owner, other-owner, staff, customer and both support views. Exercise an unpaired owner with no password, unlink/re-pair, an ownership change, a declined or unavailable handoff, and an actual old build's normal sign-in and recovery. For custom domains, verify the installer-selected address matches the agency's current public origin.
- Rehearse the authoritative inventory and invitation continuity procedure. Confirm backup restoration and rollback on isolated copies. Carry out the call and booking checks and approval gates in the cutover guide before and after any authorized pilot.

## Pilot one agency on the existing Sage service

1. Reconcile the pilot's Sage buyer ID, private wizard entitlement, any reviewed Twin identity, mailbox, agency owner, and hosting project, environment and app service IDs. Record the prior agency deployment and Sage image for rollback. Verify that the agency's `PUBLIC_URL` equals the completed install origin selected by Sage and that `SUPPORT_SYNC_URL` is the **canonical Sage site origin** plus `/api/sync`. A legacy hostname that redirects the redemption POST cannot complete this handoff. Verify the existing per-installation credentials are provisioned. Leave an installation with a mismatched origin or missing trust on ordinary login.
2. Install the reviewed stage-2 Sage executable with the portal off, keeping its existing SQLite volume. Use the setup-site-only release path with `BUNDLE` unset. On the named agency's **existing app service only**, deploy the reviewed agency image pinned by digest or upload the reviewed source to that service with its existing `deploy/Dockerfile`. On Railway, select the reconciled project, environment and service for this deployment. Keep its existing database, variables, domain and update schedule. Wait for migration `036_buyer_portal.sql` and a healthy `/api/health`. Keep the shared package catalogue and “latest” channel at their prior versions throughout the pilot.
3. Set `UNIFIED_BUYER_PORTAL=1` in the **pilot app service's** runtime variables and redeploy that service. Leave the flag unset on other agencies. On the Sage host, derive the scope value from the original buyer row. For the example below, replace `42` with the reconciled ID. Run from `/opt/setupsite`. The query prints only the scope value and uses the existing 256-bit setup-code fingerprint. The private wizard code is never needed.

   ```sh
   docker compose exec -T -e PILOT_BUYER_ID=42 site bun -e '
     import { Database } from "bun:sqlite";
     const d = new Database("/data/site.db", { readonly: true });
     const r = d.query("SELECT id, lower(hex(code_hash)) AS fingerprint FROM buyers WHERE id = ? AND demo = 0 AND revoked_at IS NULL").get(Number(process.env.PILOT_BUYER_ID));
     if (!r || r.fingerprint.length !== 64) throw new Error("Active pilot row missing");
     console.log("buyer:" + r.id + ":" + r.fingerprint);
   '
   ```

4. Merge this setting into the Sage project's `/opt/setupsite/docker-compose.override.yml`, preserving existing overrides. Replace the entire quoted placeholder with the exact output of step 3. The deploy script regenerates its environment file from a fixed list, so keep the pilot setting in the Compose override.

   ```yaml
   services:
     site:
       environment:
         UNIFIED_BUYER_PORTAL: "buyer:<id>:<fingerprint>"
   ```

   From `/opt/setupsite` run `docker compose up -d --no-deps --force-recreate site`. Wait for the service to become healthy. The scope checks both ID and fingerprint on email lookup, code verification, authenticated portal access and ticket redemption. If SQLite later reuses the ID for a new buyer, that record cannot inherit the pilot.
5. On Sage's canonical HTTPS origin, use the pilot invitation or `/buyer`, verify the mailbox and check the wizard and dashboard. Confirm that a second controlled, non-pilot mailbox gets the generic code screen and receives no mail. Check the existing private setup link and ordinary agency sign-in. Verify the shared release and other agencies' deployments stayed at their recorded versions.

### Switch off and roll back

1. In the Sage override, set the pilot switch to `"0"` and recreate `site` with the command above. This stops new code requests, access to the portal and ticket redemption once all old instances have drained. Existing wizard links and ordinary agency sign-in continue to work.
2. While the **agency** flag is still on, use a native owner session and **Settings → Account → Manage buyer portal sign-in → Unlink**. Then set the flag to `0` on that agency and redeploy it. Verify its existing native owner session and recovery route, and that a previously issued portal cookie cannot open the dashboard. If Sage is unavailable, the agency owner can unlink locally. If unlink is unavailable, turning off the agency flag on every replica blocks portal sessions while it is off.
3. Before re-enabling after a temporary switch-off, allow eight hours from the last enabled Sage process for all earlier Sage sessions and codes to expire, or invalidate that buyer's rows in `buyer_portal_codes` and `buyer_portal_sessions` in one SQLite transaction with foreign keys enabled. Handoffs cascade from sessions. Keep reviewed decisions for withheld Twin identities. A later approved restart after unlink requires the native owner to **Re-pair**.
4. To revert the agency executable, restore the recorded prior deployment on that one service, leaving PostgreSQL and migration 036 in place. This round's portal sessions store a `bp1.`-prefixed hash. Release 1.0.30 looks up a bare SHA-256 hex hash, so its reader misses every such cookie, including unexpired rows. Its native inserts use the new column's default of false. If a pre-round-2 build issued portal sessions in that database, unlink on the compatible build first or drain all issuing replicas and wait fifteen minutes before reverting. To revert Sage itself, restore the prior image on the same volume. Preserve customer writes made during the pilot.

| Sage | Agency | Buyer experience |
| --- | --- | --- |
| Enabled for this buyer | Old build or flag off | The portal and original wizard work. **Open agency dashboard** leads to the agency's ordinary `/login`. |
| Off or buyer outside scope | Enabled | Sage issues no code or session for that buyer and refuses handoffs. The agency's ordinary sign-in, recovery and local unlink remain available. An existing portal-issued dashboard session has the fifteen-minute bound above. |
| Unreachable | Enabled | The agency issues no session without successful online redemption. Its return page offers normal sign-in if confirmation fails. If the browser is already on the unreachable Sage origin, open the agency's own `/login` directly. Existing local sessions follow their usual expiry and local checks. |

The joined candidate has passed both ThinkCentre typechecks, the build, the agency suites with both flags enabled and disabled, and the isolated rollback check against the 1.0.30 executable. Fixtures use synthetic identities and in-memory mail. `CHROMIUM_PATH=/path/to/chromium bun test/buyer-portal-phone.mjs` from `download-site/` additionally exercises the buyer portal in a real 390px Chromium viewport on loopback: email-code sign-in, launch progress, setup link, refresh and sign-out. The synthetic SQLite snapshot was restored into a separate directory and started successfully. The optional `RUN_BUYER_HTTPS_BROWSER=1 CHROMIUM_PATH=/path/to/chromium bun test server/buyerPortal.db.test.ts` from the repository root also passed: real browser navigation across distinct fixture HTTPS origins mapped to loopback, including the return form and secure native agency session. Its server-to-server transport and mailbox remain in-process. Real deployment proxy behavior, mail delivery, restoration of an authorized production backup and authoritative AppDeploy inventory remain release gates.
