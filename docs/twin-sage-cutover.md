# Twin and Sage: AWS master admin cutover

## Production target

Run one master admin on the existing Sage AWS service in Sydney, initially at `https://setup.sageai.agency/admin`. Both operators use individual logins. This service owns the master admin and its backend. The separate Twin AppDeploy owner console is transitional, not a runtime dependency for the finished master admin. Work Server is for development and testing. Build the production release from reviewed GitHub `main`.

The installer and current Sage SQLite volume stay in place. Copy and verify the Twin records needed for the merger in staging before any production write. Existing sites, private links, buyer access, installations, sync identities, settings, provider authorisations, calls, bookings and buyer-owned databases stay in place. Preserve both support views, health and sync, alerts and logs, per-agency push updates and current auto-update choices.

## Source recovery milestone

The setup site's running image matches the previously published installer source plus the recovered `server.ts` route and `twin-portal.ts` adapter for the existing Twin onboarding bridge. Those two files were checked against the running AWS container. They preserve the current handoff and do not migrate customer data. This is baseline source recovery, not the unified master-admin implementation or approval to deploy it.

The default branch was an ancestor of the existing agency release line but did not contain the installer tree. This draft brings the release baseline under review; it is not a request to deploy an agency-dashboard bundle or enable a shared update channel.

## Work Server prototype

- `UNIFIED_LAUNCH_PLANNING=1` enables website, assigned domain and launch status on the existing AWS agency screen. It never publishes a website, changes DNS, connects a provider or sends a buyer email. It is off by default. The read-only reconciler takes stable IDs and refuses ambiguous links.
- The client-only support contract is tested with a single-agency PostgreSQL fixture. Older agency builds do not confirm a client-only grant. The candidate must not replace the live Sage support flow until there is a safe per-agency rollout for compatible versions. A shared package publish is not a pilot.
- `ROLLBACK_BASELINE=/path/to/isolated/baseline bun scripts/rehearse-console-rollback.ts` (from download-site) exercises the new and old installer builds against one synthetic SQLite workspace. It tests the snapshot separately and switches executable builds without reverting data. Full production recovery and existing invitation continuity are still release gates.
- New-buyer portal sign-in and existing Twin record migration are separate unfinished work. Do not enable the prototype in production to work around them.

## Gates before cutting over

1. Identify and reconcile every existing agency and pending buyer, using existing stable mappings. Account for offline or unlinked records explicitly. Fail closed on uncertain matches; no matching or merging by a name or email alone.
2. Rehearse the new buyer flow and compatibility for existing invitations and sign-in on test data. Prove both support views enforce current permissions, including client-only support access. Check health, connections, alerts, logs, and update controls against the current admin.
3. Back up the installer data and deployable release. Prove restoration in isolation and prove switching back to the last working AWS release without overwriting newer customer data. Keep the existing listeners and support connections working during the switch.
4. Test a non-customer workspace first. If a live pilot is needed, use only the named agency and an isolated update; do not publish to the shared auto-update channel. Verify a live call and booking before and after the pilot.
5. Only when all gates pass, cut over the AWS master admin and retire the AppDeploy owner console. Keep existing buyer links valid or provide a tested compatibility path. Multiple front-end dashboards for one client and the separate billing pull request are outside this merge.
