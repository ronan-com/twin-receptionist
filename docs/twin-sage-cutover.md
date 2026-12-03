# Twin and Sage: AWS master admin cutover

## Production target

Run one master admin on the existing Sage AWS service in Sydney, initially at `https://setup.sageai.agency/admin`. Both operators use individual logins. This service owns the master admin and its backend. The separate Twin AppDeploy owner console is transitional, not a runtime dependency for the finished master admin. Work Server is for development and testing. Build the production release from reviewed GitHub `main`.

The installer and current Sage SQLite volume stay in place. Copy and verify the Twin records needed for the merger in staging before any production write. Existing sites, private links, buyer access, installations, sync identities, settings, provider authorisations, calls, bookings and buyer-owned databases stay in place. Preserve both support views, health and sync, alerts and logs, per-agency push updates and current auto-update choices.

## Canonical origin and existing hostname compatibility

The admin-only alias is not a buyer portal origin: requests outside the existing admin/OAuth paths there redirect to `/admin`. The reviewed future setup-site deployment should use `DOMAIN=setup.sageai.agency` so `SITE_URL` and the canonical Caddy site serve both `/admin` and `/buyer` (with the respective feature flags and session checks). Do not simply enable a buyer flag on the admin-only routing alias.

Before any authorized staging or release, identify the current generic setup hostname from the approved active site configuration and DNS, verify its previous API callers and private wizard links, and retain that hostname, its DNS, HTTPS and the existing SQLite volume. Pass the confirmed previous generic hostname as `LEGACY_SETUP_DOMAIN` when changing the canonical hostname. Its Caddy site shares the direct backend route, not a redirect, so historical API POSTs and private setup paths keep their host, URI and method; the existing dedicated Chloee provider/broker alias and the default admin alias continue their established behavior. A legacy host equal to the canonical host is deduplicated; a conflicting dedicated alias is refused. Do not guess a host or register a new alias merely to run a fixture.

Offline rehearsal, from the repository root (the previous hostname in this example is fictional):

```sh
bash download-site/test/setupsite-caddy.sh
# On an isolated machine with the deployment's actual Caddy version:
CADDY_BIN=caddy bash download-site/test/setupsite-caddy.sh
bash download-site/deploy/aws/render-setupsite-caddy.sh setup.sageai.agency '' previous.example.com
```

The canonical and optional legacy site route retains the default `128KB` request limit except for exact POSTs to `/admin/training/add` (2 MiB video plus 32 KiB form overhead) and `/admin/sales-packages` or `/buyer/packages` (256 KiB URL-encoded forms); authentication, origin/CSRF checks and application body limits still apply. Before acceptance, validate the full isolated Caddy configuration (including other sites and duplicate hostname conflicts), verify a controlled authenticated training upload and long offer form, check ordinary request limits and buyer/admin paths, and rehearse historical API and wizard compatibility with controlled data. The routing renderer does not authorize production deployment, DNS changes or a shared agency-bundle publication.

Record the previous canonical and alias configuration and deployment image for rollback before any approved change. Keep `BUNDLE` unset for an installer-only rollout. If the replacement Caddy config fails validation/reload, the deployment restores its prior site file; that does not roll back the setup-site container or its `SITE_URL`, so use the separately rehearsed release switch-back and restore the recorded routing settings without overwriting newer customer data.

## Source recovery milestone

The setup site's running image matches the previously published installer source plus the recovered `server.ts` route and `twin-portal.ts` adapter for the existing Twin onboarding bridge. Those two files were checked against the running AWS container. They preserve the current handoff and do not migrate customer data. This is baseline source recovery, not the unified master-admin implementation or approval to deploy it.

The default branch was an ancestor of the existing agency release line but did not contain the installer tree. This draft brings the release baseline under review; it is not a request to deploy an agency-dashboard bundle or enable a shared update channel.

## Work Server prototype

- `UNIFIED_LAUNCH_PLANNING=1` enables website, assigned domain and launch status on the existing AWS agency screen. It never publishes a website, changes DNS, connects a provider or sends a buyer email. It is off by default. The read-only reconciler takes stable IDs and refuses ambiguous links.
- The client-only support contract is tested with a single-agency PostgreSQL fixture. The setup-site candidate refuses client-only access unless the agency confirms that the grant is bound to the requested client. Older agency builds remain compatible with the separate agency-level support action, subject to their existing support controls; they cannot offer client-only support until upgraded. The candidate shows a clear compatibility notice instead of returning an unscoped link. Existing production is untouched; a shared package publish is not a pilot.
- `ROLLBACK_BASELINE=/path/to/isolated/baseline bun scripts/rehearse-console-rollback.ts` (from download-site) exercises the new and old installer builds against one synthetic SQLite workspace. It tests the snapshot separately and switches executable builds without reverting data. Full production recovery and existing invitation continuity are still release gates.
- The Stage 1 importer below handles a supplied inventory. The authoritative export, buyer sign-in and invitation continuity remain cutover gates.

## Gates before cutting over

1. Identify and reconcile every existing agency and pending buyer, using existing stable mappings. Account for offline or unlinked records explicitly. Fail closed on uncertain matches; no matching or merging by a name or email alone.
2. Rehearse the new buyer flow and compatibility for existing invitations and sign-in on test data. Prove both support views enforce current permissions, including client-only support access. Check health, connections, alerts, logs, and update controls against the current admin.
3. Back up the installer data and deployable release. Prove restoration in isolation and prove switching back to the last working AWS release without overwriting newer customer data. Keep the existing listeners and support connections working during the switch.
4. Test a non-customer workspace first. If a live pilot is needed, use only the named agency and an isolated update; do not publish to the shared auto-update channel. Verify a live call and booking before and after the pilot.
5. Only when all gates pass, cut over the AWS master admin and retire the AppDeploy owner console. Keep existing buyer links valid or provide a tested compatibility path. Multiple front-end dashboards for one client and the separate billing pull request are outside this merge.

## Local-only pilot and rollback acceptance checklist

This checklist is a rehearsal plan, not permission to contact real buyers, enable production flags, publish a shared release, or change AWS, Railway, DNS, provider, or database resources. Perform the complete sequence first with one fictional, non-customer agency and one controlled excluded identity on the designated isolated test host. No pilot on an actual agency is authorized by this document. Record pass/fail and time for each check, with test IDs only; exclude mailbox contents, private URLs, provider keys, cookies and tokens from reports.

| Gate | Before the rehearsal | After enabling only the named pilot |
| --- | --- | --- |
| Identity and reservation | Record original stable Twin/Sage ID pair, Sage code fingerprint, accepted/withheld review revision, verified owner/recovery identity and authoritative account, email, brand and installer reservations. Resolve missing/conflicting records without recreating or merging by name/email. | Same agency row, mappings, setup and owner remain; only the intended buyer receives a test code. Original ordinary login/recovery and any intentionally retained legacy setup route still work; excluded, expired, revoked, wrong-account and duplicate-mapped identities do not enter the portal. |
| Deployment and data | Pin current installer/agency executables, persistent volume and database identities, canonical/legacy host routes, support credentials' presence and current auto-update choice. Rehearse restoring an isolated snapshot separately from executable rollback. | Only the isolated pilot's intended app service and local feature scope changed. Database/volume, DNS and established routes are unchanged; logs and sync/check-ins continue. Shared bundle/version and other agency release paths remain untouched. |
| Real service parity on controls | On the non-customer fixture capture a successful inbound call, its event/history and booking, plus controlled booking change/cancel, calendar result, email/text behaviour where already configured and both authorized support scopes. Check client-only access cannot open any other client. | Repeat the same checks and compare outcomes, including ordinary owner and client sign-in, support view boundaries, health, alerts, logs and customer data continuity. No new provider authorisation or external side effect without separate approval. |
| Buyer journey and public content | Capture approved legacy invite behavior, setup step, public website/pricing snapshot, video playback and expected support/ticket contents using fixture data. | Exercise new invitation, OTP, progress, original setup link, dashboard handoff or normal login fallback, website export, published-only pricing, training, support replies and any explicitly reviewed renewal. Verify no private sell-side data is public; original assets and URLs remain compatible. |

**Stop immediately and enter rollback** if identity/owner or reservation is uncertain, a second or revoked/expired account can gain access, any existing setup/native login/recovery route fails, an agency/customer has unexpected data or changed provider/auto-update settings, either required support scope leaks or stops working, the controlled inbound call or booking fails, shared releases or other agencies change, or health/TLS/sync/data-integrity checks degrade. Do not send another invite, renew a customer link or broaden the scope to work around a failure.

**Rehearse rollback:** freeze further pilot changes; disable the scoped buyer portal on the isolated installer and drain old processes, unlink the portal pairing from the pilot's native owner session and disable the agency flag, then return only the affected services to their recorded executable versions and routing configuration on the same persistent stores. Follow the detailed [switch-off and rollback procedure](twin-sage-buyer-signin.md#switch-off-and-roll-back) for expiring or invalidating old grants. Never restore a pre-pilot database over newer records just to roll back code, reset a buyer ID or rotate unrelated credentials. If legacy links were explicitly renewed, keep the authorized replacement; reverting the executable must not revive abandoned credentials. Repeat the pre-pilot identity, native sign-in/recovery, call, booking, health, sync, support-scope and public-content checks; record any unresolved differences. A backup restore is rehearsed separately in isolation. Stop if rollback cannot be verified rather than declaring recovery from a health check alone. No retirement of AppDeploy or live cutover until authoritative inventory, media/assets, backup restoration, verified pilot results, repository review and explicit owner authorization all pass.

A renewed invitation has a 14-day expiry that the older executable at `6307517` cannot enforce. The combined executable continues to enforce recorded expiries with launch planning switched off. Before switching executables after any real renewal, verify that the rollback target denies the expired wizard, portal and OAuth callback in a restored copy. If it cannot, use the combined executable with its optional UI disabled until a compatible rollback image is available. Preserve new setup progress and invite history during either switch.

## Stage 1 candidate

The ThinkCentre passed 747 agency tests and 59 setup-site tests with planning on and off for round 2 and confirmed both earlier importer fixes. Round 3 still needs the installer typecheck, suites and rollback rehearsal there. No Stage 1 inventory or deployment has been applied to production.

### Owner console

With `UNIFIED_LAUNCH_PLANNING=1`, create a real agency on `/admin` with the owner's details, agency name, public brand, domain and website. Website and domain can stay pending. Submitting the same create form again returns the original agency. Creating the agency, prefill, launch plan and form receipt share one SQLite transaction. Sending the invitation is a separate operator action using the existing preview.

The list and agency overview show the Sage invitation, setup step, public website, domain, installation evidence, latest stored check-in, Twin link and one next action. Imported Twin status and invitation state have their own labels. Setup, support, health, updates, alerts, tickets and logs continue through the existing Sage controls. A plan edit saves brand and planning details together. A stale browser form asks the operator to review the current values. The wizard uses the assigned brand on the owner details step and suggests the launch domain in the domain form. The owner still confirms their details and authorises their own providers.

### Operator sign-in and history

Keep both authorised addresses in `ADMIN_EMAILS`. Each operator signs in with a one-time link, opens **Settings**, and saves a personal password. The existing emailed recovery link and server-side `bun admin.ts admin-link <authorised-email>` both work. Password enrollment requires that link session and the session's form token. A shared-password session alone cannot set a password. The candidate stores an Argon2id hash per address in `admin_operator_passwords`. The link proof is consumed on save. The operator stays signed in and their other sessions end.

While planning is enabled, an enrolled operator signs in with their personal password or a new email link. An operator awaiting enrollment can still use the configured shared password or a link. During that transition the shared credential can identify any unenrolled address. Enroll both operators and verify recovery for both in staging before relying on individual attribution. Turning the flag off restores the original shared-password and link behaviour. On re-enable, an enrolled operator's individually verified session survives until logout or expiry. Presenting a session issued while planning was off ends that session and requires a fresh sign-in.

After an authenticated admin action passes form protection, the handler records its result in `admin_action_results`. The agency overview shows up to 30 recent results with the operator, action, outcome and UTC time. Fleet and account actions have no agency when none applies. The log keeps fixed action names and agency identifiers. Form values, response bodies and private URLs are excluded. A queued install or update records the outcome of the request. The later install and check-in screens provide completion evidence. A failed log write leaves a gap and emits a server diagnostic. Earlier attempt-only rows, if present in a staging database, have no known outcome.

### Twin inventory

Use an authorised private export, on an isolated copy of the existing installer database. The importer reads a JSON object with `buyers` and optional `reviewedLinks`. Each buyer requires a Twin UUID. The remaining fields are optional. This example is synthetic.

```json
{
  "buyers": [
    {
      "id": "aaaaaaaa-1111-4444-8888-aaaaaaaaaaaa",
      "brand": "Example Agency",
      "domain": "agency.example.test",
      "website": "https://agency.example.test/",
      "status": "in setup",
      "invitationState": "accepted"
    }
  ],
  "reviewedLinks": [
    { "portalId": "aaaaaaaa-1111-4444-8888-aaaaaaaaaaaa", "sageId": 1 }
  ]
}
```

From `download-site/`, the first command opens the database read-only. The second is the explicit apply form for a staging rehearsal.

```sh
UNIFIED_LAUNCH_PLANNING=1 bun launch-import.ts /path/to/staging/site.db /path/to/private/inventory.json
UNIFIED_LAUNCH_PLANNING=1 bun launch-import.ts /path/to/staging/site.db /path/to/private/inventory.json --apply
```

The importer also accepts the reference portal's `brand.name`, `brand.domain`, `websiteUrl` and `inviteState` fields. Supply verified status and invitation labels from the inventory. Omitted or null fields preserve earlier source values. An empty string explicitly clears that source field. The import only copies the listed planning fields. Treat the input and report as private. A complete, supported v37 export and the meaning of its states still need owner verification.

- `matched` lists existing and reviewed one-to-one stable links. Case variants of a Twin UUID identify the same buyer. An existing mapping retains its stored spelling and original agency ID.
- `unmatchedTwin` and `unmatchedSage` identify unlinked records. Apply holds unmatched Twin records in `twin_launch_buyers`. They appear under **Needs review** on the admin list. To resolve one, verify the stable IDs and supply a reviewed pair in a subsequent run.
- `invalid` gives the one-based buyer row, its Twin UUID when valid, and a validation reason. A brand can contain up to 60 characters on one line. Dry run and apply skip every copy of an invalid buyer, preserving its existing metadata and mappings. Other valid buyers can proceed. A long brand already stored by an earlier candidate is flagged on the linked agency for correction and excluded from wizard prefill.
- `ambiguous` identifies the affected IDs and reason, including duplicate IDs, conflicting links, missing inventory, and links to demo or revoked agencies. Those records are skipped. Independent valid records can still apply. Inspect this list even when the command exits successfully.
- `offline` means an active Sage agency has no stored sync snapshot. It is not a reachability check.
- `applied` counts new mappings and `saved` counts inserted or changed Twin source rows. Both are zero on dry run. Apply reconciles again inside one immediate transaction. Identical input produces zero additional changes. An invalid document or malformed reviewed link rejects the batch. A database write failure rolls back the transaction.

Each field an operator changes in Sage takes precedence over the Twin default, including a field they clear. Untouched fields continue to follow the source. Confirming publication also retains the website URL that was confirmed. Plans saved by earlier versions keep their recorded values. While the flag is on, the legacy bridge defers new provisioning for held inventory records until their mapping is reviewed. Importing does not create or rename an agency, send mail, change DNS, modify invitations, or replace Sage setup, sync or provider data. A Twin invitation label is historical metadata. Its bearer token and identity stay in the original system.

### Verification and remaining gates

The flag defaults off. An installation that has always run with it off creates no Stage 1 tables. Previously created additive tables remain on disk when the flag is switched off. The new fixtures cover both operator accounts, email-link-only configuration, rollback to shared sign-in, action failures, importer and plan transaction rollback, conflict isolation, repeat runs and before/after comparisons on a synthetic Sage database.

An enabled bridge answers a held buyer's verified claim with HTTP 409, code `needs_review` and `retryable: false`. Further claims for the same UUID stay on hold until review. The flag-off and older bridges use their original case-sensitive lookup and cannot enforce inventory holds. Resolve held IDs and verify the exact spelling used by Twin before resuming provisioning during a rollback. The existing mapping's foreign key protects linked agencies from deletion. Operators can revoke their setup link.

For the round 3 comparison on the ThinkCentre, run `COMPARE_FLAG_OFF=1 ROLLBACK_BASELINE=/path/to/77bcf55/download-site bun scripts/rehearse-console-rollback.ts` from `download-site/`. The fixture compares the list, agency overview, assisted setup and settings pages, ignoring inter-tag whitespace and the live polling timestamp. It exercises the older installer deleting an unlinked agency and signing out on the newer database, then switches back and checks session access, imported metadata, agency identities and foreign keys.

Claude Code should run the installer typecheck and full installer suite on the ThinkCentre, including the new isolated flag-on, flag-off and link-only configurations. Run the 390px browser fixture from `download-site/` with `node test/stage-one-phone.mjs` and a local Chromium (`CHROMIUM_PATH` can select its executable). It creates an agency, compares the list with the record, and opens the invitation preview. Rehearse the two operator enrollments and an import against an authorised staging copy. Live buyer reconciliation, invitation and buyer sign-in continuity, the real backup restore, version-specific support checks and cutover approval remain outstanding.


### Joined candidate verification — 3 December 2026

Tested only on the ThinkCentre with fictional agencies and temporary SQLite/PostgreSQL data. Both TypeScript checks and the production build passed; the agency suite passed 748 tests and the setup-site suite passed 61 tests in each of the both-flags-on and both-flags-off configurations (zero failures). The separate 390px Chromium master-admin and buyer-portal fixtures passed. The real cross-origin HTTPS browser fixture passed with a secure native owner session, using loopback TLS origins and an in-memory mailbox/backchannel. The server rollback fixture against release 1.0.30 passed. Installer switch-back against 77bcf55, flag-off page comparison, and a separate restored synthetic snapshot all passed. Client-only support now fails closed for older agency versions.

These results are not production acceptance. Verify the authoritative Twin inventory and original invitation continuity, real email/provider delivery on an approved non-customer staging installation, restore an authorized production backup into isolation, and complete operator/repository release gates before proposing any cutover. No live agency, release, GitHub branch or production database was changed.

### Reviewed public-offer delivery (local candidate)

Twin v37's backend exposes `GET /api/public/chloee-pricing`; its Covefield
static landing bundle actually fetches `./pricing.json` with credentials
omitted and caching disabled. Sage's separate public-offer endpoint supports
both paths as well as `/businesses/covefield/pricing.json` for the original
static subdirectory. The JSON shape is the v37 public package list, without
internal IDs, revisions, private drafts or inherited/fallback pricing. The
existing generic website preview and downloadable HTML use the same explicit
published snapshot embedded by the static renderer; no private login/contact
details are substituted.

The endpoint is disabled by default. After reconciling the authoritative
website host, installation identity, publication, and existing URLs, set
`PUBLIC_OFFER_HOST_BINDINGS` in the setup site's operator-controlled environment
to a JSON array with entries of the following shape (fictional example):

```json
[{"host":"agency.example.test","buyerId":123,"codeHash":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}]
```

The fingerprint pins the existing buyer row, not an authentication secret or
setup link. A code change requires fresh operator review. The buyer must also
have a locally assigned matching HTTPS website marked published in its launch
plan. Duplicate website assignments, including unresolved imported suggestions,
private setup-host collisions, inactive accounts, malformed configuration,
missing snapshots, and unknown hosts fail closed.

On separately approved staging, use an explicit matcher in the **existing
reviewed public website's** Caddy site block (not a customer deployment or
the setup-site catch-all). For example, for a site served at the legacy path:

```caddyfile
@public_offer {
    method GET
    path /api/public/chloee-pricing /businesses/covefield/pricing.json
}
handle @public_offer {
    reverse_proxy setup-site:4500 {
        header_up Host {http.request.host}
    }
}
# Preserve the site's remaining existing static/application handlers.
```

For a root-hosted static bundle substitute `/pricing.json` for the legacy
subdirectory path. Only the exact reviewed path(s) must be forwarded; never
the whole site or private setup routes. The AWS setup-site container is on
`twin_default` with no published port, so the proxy target remains internal.
Preserving Host is mandatory; a forwarded host header or query parameter
cannot select a different installation. Same-origin renderer requests need
neither a cookie nor CORS. On the designated staged host, verify this through
the actual HTTPS proxy and the static site's fetch, not just direct requests
to the setup app. Preserve prior reviewed assets, contact links and pricing
fallback until this is accepted. No DNS, live Caddy, website assets, customer
deployments or external data were changed by this local implementation.

### Offline reviewed launch checks

The v37 and Sage seven check IDs are identical: `hosting`, `voice`, `number`,
`calendar`, `billing`, `client`, `call`. The offline
`download-site/launch-review-import.ts` command creates only new native review
rows, including the separate business mailbox, from a reviewed stable
workspace/installation mapping. A source status label, legacy verified flag
without all seven checks, or a changed destination is not evidence and cannot
synthesize a verified handover.

A synthetic input row (substitute reviewed source records and destination
fingerprints) is:

```json
{"reviews":[{"portalId":"a515b420-fdbc-422d-8c42-464536f8bbed","sageId":123,"sageCodeHash":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef","sourceRevision":5,"evidenceReviewed":true,"brandName":"Fixture Voice","websiteUrl":"https://agency.example.test/","dashboardUrl":"https://app.agency.example.test","contactEmail":"public@example.test","checks":["hosting","voice","number","calendar","billing","client","call"],"verified":true}]}
```

On an approved **disposable offline copy**, run from `download-site`:

```sh
bun launch-review-import.ts /path/to/site.db /path/to/reviews.json
# Review the dry-run plan; add each reported expectedRevision to its input row.
bun launch-review-import.ts /path/to/site.db /path/to/reviews.json --apply
```

The dry run opens SQLite read-only and outputs only reviewed stable IDs and
destination revision fingerprints. For all checked rows, local installation
readiness, brand, published website URL, dashboard origin and business mailbox
must match reviewed evidence. The operator must independently confirm the old
check evidence still describes the intended installation. If evidence is
missing or has changed, omit completion and arrange re-verification rather
than asserting tests took place. No installer, customer, provider, login,
billing or live page is modified. Apply is atomic, insert-only, uses the same
native review validation and invalidation triggers, and records a provenance
receipt; exact retries are no-ops, changed destination/source rows fail closed.
