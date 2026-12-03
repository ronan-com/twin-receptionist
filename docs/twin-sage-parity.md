# Twin v37 → Sage AWS migration checklist (updated 4 December 2026)

**Source audit and local build status.** The reference is the exact read-only AppDeploy source snapshot
`twin-technologies-business-launch-l4ljql`, version `1796208260239` (v37), inspected with
`src_glob` and `src_grep`. Source paths/line ranges below refer to that snapshot for Twin and to the joined
checkout for Sage. No customer records, credentials or production resources were consulted. “Equivalent” means
an identifiable replacement for the named capability in source, not a passed production gate; “partial” means
a replacement covers only some behavior; “pending” means no corresponding implementation was identified in Sage.
Neither the Stage 1 metadata import nor Stage 2 buyer sign-in is a full Twin product migration. The merged baseline `0d4a628` passed 748 agency tests and 75 setup-site tests per feature-flag configuration on the ThinkCentre. Browser checks covered two synthetic buyers, operator recovery, support isolation and training playback. Production acceptance remains open.

| Capability | v37 evidence | Sage candidate status and acceptance |
| --- | --- | --- |
| Owner console, agency list, installer and progress | `src/Portal.tsx:681–792,1317–1995`; `backend/index.ts:698–885` — buyer list/create, prepare, identity, website/dashboard links, progress. | **Partial.** `download-site/admin-web.ts`, `launch-planning.ts`, `launch-import.ts` support agency creation, stable mappings, planning, and existing Sage administration; separate operator accounts and audit history exist. The combined console includes Jesse-style navigation, summary cards, exact existing-setup attachment, and industry editing. Reconcile every buyer, including unmatched/offline/invalid, with a reviewed stable-ID map; preserve original IDs, existing setup URLs, setup/provider data and history. Prove both operators can access and recover independently. |
| Sales-package customization **and public publication** | `src/PackageEditor.tsx:11–54`, `src/model.ts:141–166`, `backend/index.ts:360–460,554–562`: owner defaults, inherited buyer offer, buyer revision-guarded override, distinct published website offer/revision and a public Chloee pricing endpoint restricted to the controlling workspace. | **Local editing, snapshots and public delivery implemented; existing public host cutover pending.** `download-site/sales-offers.ts` implements standard and inherited agency offers, private revision-guarded overrides, v37 field limits and a separate explicit, revisioned snapshot for the authorized website renderer. Website exports use the published snapshot. The public-offer route also serves same-origin pricing JSON for an explicitly bound website host. Public host activation needs separate approval. Software release bundles and `server/customerBilling.ts` are separate. Migrate reviewed standard, per-agency and published offers; verify stale edits, ownership, published-only output and no invoice or billing changes. Real host binding and public pricing continuity remain pending. |
| Sales kit **and** marketing/outreach | `src/SalesKit.tsx:45–94` provides prospect/sales-tracker/pricing CSVs, outreach scripts, demo/objection and client onboarding TXT downloads, buyer brand personalization; `src/Portal.tsx:813–881` provides walkthrough and marketing. | **Local buyer sales and marketing workflow implemented.** `download-site/buyer-sales-kit.ts` and authenticated `buyer-portal.ts` expose the six text/CSV downloads with buyer-specific outreach, pricing formulas and lead/demo/objection/seven-day guidance. The public sample in `launch-preview.ts` is intentionally limited; no private sales materials or actual leads are exposed there. The signed-in sales and training screens include the v37 outreach walkthrough with its approved Loom embed and fallback, plus first-week and sales guidance. Owner-curated external assets and live video availability still require acceptance. |
| Training video library | `src/Portal.tsx:1093–1174`, `backend/index.ts:283–290,1030–1122`: owner upload/delete, authorized viewer listing and playback, stored video objects or external links. | **Partial.** `download-site/training.ts` and authenticated admin/buyer routes implement shared library metadata, owner add/remove, approved HTTPS external links and private MP4/WebM playback with SQLite BLOB storage. Uploads are currently limited to 2 MB and 50 entries; generic external links open directly. The pinned outreach Loom has a narrowly scoped embed on signed-in training and sales pages. Private media above the current upload limit needs a supported storage migration if any is found. Export authoritative IDs, titles/descriptions, ordering, bytes and permitted links. Verify playback/range access, authorization, deletion, limits and restore; do not make private media public. |
| Launch checks / live handover | `src/model.ts:103–139`, `src/Portal.tsx:734–792,1724–1755,1944`, `backend/index.ts:322–324,846–867`: explicit checks for owner access, voice configuration, number, calendar, test payment, customer setup and end-to-end call; required details/checks before verified handover; changed identity/links invalidate verification. | **Equivalent in scope for local seven-check operator attestation; migration and real evidence pending.** `download-site/launch-review.ts` implements persisted checks and verified handover, requires valid active setup/business details, published website, usable dashboard and separate contact email, and rebases/reset checks and verification when handover evidence changes. Buyer sees check progress; operator controls verification. The offline launch-review importer can preserve reviewed check evidence and final verification only for an exactly matched, ready destination. Otherwise require re-verification; do not synthesize completed checks. Verify stale forms, changed identity/links, restored values, and fictional call/booking/change/cancel, payment and customer invite/reset. |
| Support | `src/Portal.tsx:882–1091,1984`, `backend/index.ts:985–1029`: buyer support ticket creation/replies, owner replies/status. | **Equivalent in scope for buyer-to-operator support; historical migration pending.** `download-site/buyer-portal-support.ts` and authenticated `buyer-portal.ts` add buyer ticket creation/history/replies, including before install, with existing ticket storage and operator views/replies/status in `tickets.ts` and `admin-web.ts`; installed-agency paths in `server/tickets.ts` remain. The offline support-import.ts command accepts mapped threads and defaults to a read-only dry run. Reconcile the authorized export and prove isolation, status transitions and attachments. Compatible agency apps confirm the client scope. On older apps the operator can explicitly request agency-wide support with the selected business as the starting view. A conflicting scope confirmation is refused. |
| Buyer identity, existing setup linkage and dashboard handoff | `backend/index.ts:44–120,175–270,477–697`: AppDeploy account mapping, email/brand/installer reservations, activation, private setup claim, one verified buyer dashboard grant; `src/access.ts`, `src/Portal.tsx:633–653,2133–2375`. | **Partial.** `download-site/buyer-portal.ts`, `buyer-portal-store.ts`, `buyer-portal-eligibility.ts`, `server/buyerPortal.ts` implement scoped Sage email-code sessions and native owner handoff (flags default off). Reviewed Twin identity decisions, not matching by name/email alone. Prove the same owner reaches the same existing agency and ordinary login/recovery remains working; deny different owner, staff/customer, revoked/demo/unmatched individuals, expired/reused grants; rehearse legacy and canonical origins. |
| Invitation transitions and lifecycle | `backend/index.ts:477–520,603–697,730–815,886–942`: business invitation preview/accept, existing account join, owner-created invite, renew/revoke, expiry/account checks. `src/model.ts:248–255` distinguishes expired/revoked. | **Partial.** Sage has private invitation delivery, operator-confirmed renewal, signed selectors, code expiry and session invalidation on renewal (`assist.ts`, `buyer-portal-store.ts`, `buyer-portal-eligibility.ts`). The offline identity-review importer applies explicit accepted/withheld decisions against a stable buyer fingerprint and prior revision. Imported invitation labels are historical only; no evidence authentic v37 invitation payloads survive retirement. Map open/pending, accepted, expired, renewed and revoked states; verify old invitation continuity or supported replacement, renewal invalidates prior code, one accepted account cannot be claimed by another, no unintended email. Inventory and preserve reviewed decisions against authoritative changes. |
| Owner changes vs public contact email | `backend/index.ts:291–359,758–787,963–977`, `src/Portal.tsx:654–679,1732–1740`: identity/reservation edits and separate buyer business inbox update with previous-email guard; changes affect verification and client/call checks. | **Partial.** `download-site/launch-review.ts` now stores the separate business contact email and lets the authenticated buyer or operator edit it using an optimistic review revision; changes reset all seven handover checks and verification (conservative against v37 selective reset). It does not change sign-in/ownership, send mail or automatically replace website contact details. `assist.ts` supports owner setup/recovery; `buyer-portal-store.ts` invalidates access on login email, revocation or demo changes. Verify contact isolation, stale edits and re-verification. Offline withdrawal and re-review on the same mapped installation enforce mailbox and subject reservations. Real owner transfer and reservation reconciliation remain pending; prove prior grants revoked and verified re-pairing without changing stable installation identity. |
| Demonstration and personalized websites | `src/model.ts:207+`, `src/Portal.tsx:433–614,681–792`, `src/website.ts:11–134,137–448`: preview-only guided buyer, ready vs own-brand choices, industry/color/contact personalized site designs and ZIP download, website submission. Static `public/businesses/covefield/` holds an actual site, contact, assets, manifest and pricing. | **Partial.** `download-site/launch-preview.ts` provides a fixed fictional, read-only guided walkthrough on a public path while the buyer-portal feature is enabled of website, software, sales and checks with no login/installation/real links; separate installer demos remain in `demo.ts`. `website-template.ts` and `website.ts` implement seven static website templates and private preview/ZIP export using a reviewed local brand/domain and only an explicit published-offer snapshot; they never publish or fetch a site and deliberately omit private login/contact details. Confirm authenticated integration, preset renders, ZIP extraction, no cross-tenant exposure or preview writes; website-settings.ts stores the selected design, industry and buyer-confirmed public email/phone separately from login details. The Lottie-style option uses original illustrations. Continuity of the existing published URLs, pricing, DNS and TLS still requires real host verification. |
| AWS runtime independence and durability | v37 `backend/index.ts` uses AppDeploy auth/roles, invitations, database/transactions and storage; provides installer claim and dashboard grants, videos, buyer identity/reservations, offers and tickets. Static Covefield assets are in the snapshot; uploaded video bytes and authoritative backend records are not established by source glob. | **Partial; retirement blocked.** Sage `download-site/twin-portal.ts` still claims onboarding tickets via external fetch. The native local portal and new sales, support, review, training and export modules reduce AppDeploy dependencies, but no evidence establishes authoritative migration or replacement of public hosting, historical data and invitations. AWS `deploy/aws/docker-compose.yml` mounts `setup-data:/data`; `backup.sh` provides a verified SQLite snapshot, which now includes locally stored training BLOBs, not proof that all external/static/media/bundle objects are backed up. Prove an isolated AWS-style install with AppDeploy unavailable: existing/replacement invitation, identity, install, dashboard, package/public pricing, videos, sales kit, support and website routes work. |

## Persistent-data and cutover gates

- Identify authoritative v37 schema and export method with owners: `launch_buyers`, `launch_accounts`,
  `launch_emails`, brand/installer reservations and index state; `launch_sales_offers`,
  `launch_published_website_offers`, `launch_videos` plus file storage; buyer ticket/history/check fields;
  activation claims, invitation lifecycle and dashboard grants. See `backend/index.ts:44–120,190–270,283–460,477–1122`.
  Treat expiring grants and auth tokens as nonportable unless a reviewed compatibility mechanism proves otherwise.
- Inventory source files, external links, static site assets (including manifests, contact pages, scripts/CSS and
  pricing JSON), uploaded media, domains and public URL redirects. Stage private objects with equivalent ACLs,
  integrity hashes/byte counts, and verify URLs without exposing credentials or customer data.
- Back up an authorized source export and the existing Sage SQLite volume, plus required persistent assets, software
  packages and deployment configuration; preserve keys and authorization outside logs. Rehearse isolated restore of
  both records and media; check references/counts, permissions, page/asset delivery and rollback without reverting
  subsequent customer changes. Document which dependencies remain intentionally external (mail, DNS, hosting,
  buyer-owned providers) versus the AppDeploy platform dependency being removed.
- Run complete synthetic regression and browser rehearsals on the designated ThinkCentre; then approved non-customer
  staging rehearsal on the intended AWS origin. Existing buyer-facing sites, private setup links, calls, booking,
  provider settings, both support views and update choices are non-regression gates.
- Keep AppDeploy running during reconciliation/compatibility; do not change live data, switch DNS, deploy a shared
  release or retire the old console until owner-approved acceptance and rollback gates in
  `docs/twin-sage-cutover.md` and `docs/twin-sage-buyer-signin.md` pass.

### Offline reviewed sales offer import

After stable buyer reconciliation, prepare an authorized reviewed JSON file from v37's
`launch_sales_offers` and `launch_published_website_offers` records. Keep standard,
private agency draft, and public snapshot independent; preserve their original
positive revisions and ordered package values. A minimal **synthetic** example is:

```json
{
  "offers": [
    {"id":"standard","revision":2,"packages":[{"name":"Example","price":"A$100/month","includes":"Example reception service"}]},
    {"id":"agency-255b420f-dbc9-422d-8c42-464536f8bbed","revision":4,"packages":[{"name":"Draft example","price":"A$120/month","includes":"Example draft"}]}
  ],
  "publishedOffers": [
    {"id":"agency.example.test","buyerId":"255b420f-dbc9-422d-8c42-464536f8bbed","revision":1,"packages":[{"name":"Published example","price":"A$110/month","includes":"Example published snapshot"}]}
  ],
  "reviewedLinks": [
    {"portalId":"255b420f-dbc9-422d-8c42-464536f8bbed","sageId":1}
  ]
}
```

Use the actual reviewed stable IDs with existing one-to-one active mappings and
optionally include `sageCodeHash` (the reviewed 64-digit hexadecimal code-hash
fingerprint, not a private setup code) for each target to pin the intended Sage row.
No owner address, credentials, or other customer fields belong in this inventory.
A publication's original source host ID and buyer ID are checked independently
from its draft; the import does not create any public host binding.

On an authorized **offline copy** of the existing SQLite database, inspect the
read-only dry-run counts first; only then explicitly apply to the approved copy:

```sh
cd download-site
bun sales-offer-import.ts /path/to/existing-site.db /path/to/reviewed-offers.json
bun sales-offer-import.ts /path/to/existing-site.db /path/to/reviewed-offers.json --apply
```

The apply operation is atomic and insert-only; it writes the ordinary Sage offer
tables with provenance receipts, so an exact retry is a no-op. It rejects
conflicting or inactive mappings, duplicate source/target IDs, existing local
offers, and changed source or destination material after an import. Resolve any
such conflict by reviewing source and destination separately; the tool will not
overwrite local edits. A missing source offer remains inherited/default rather
than inventing a stored row. The v37 special-site fallback pricing when no
explicit publication exists is not synthesized into a migrated publication.
No invoice, payment configuration, live website, DNS or hosting state is changed.
