# Twin in-portal installer handoff

The AppDeploy buyer Home and Connections pages move the authorised buyer into a branded private setup screen on the same portal. A separate Sage view at the fixed legacy setup host implements the approved frame. It respects original private setup IDs, expiration rules and saved state. It does not enable Sage buyer sign-in or publish an agency bundle.

## Release sequence

1. Review and run the installer tests. Keep the legacy paths and the existing Sage deployment flags (including any live restricted rollout) unchanged. Test the active Caddy host, not a custom or buyer hostname.
2. Release the reviewed Sage change using the existing service process and confirm only the approved AppDeploy origin can frame the new page. Confirm the original setup page still sends DENY, and the existing Sage admin / restricted flags are unchanged. No database import or user reassignment is needed for this feature.
3. Apply the prepared source-only AppDeploy v37 diff on the existing app. Verify signed-out/preview routes never load private setup. From an authorised fixture, verify the Home primary action, Connections and recovery navigation, Start/form submission, Back, brand colour and responsive height. Do not issue invites or submit provider credentials as a smoke test.
4. To reverse, restore the former Twin portal build first, then revert the additive Sage route if needed. Original setup URLs keep working in either direction. Provider-driven OAuth opens a new secure window because providers can block framed sign-in.

## Checks

- In download-site: `bun test test/twin-inline-setup.test.ts` runs header, partition-free session, origin, stale/wrong scoped form and saved-progress checks. The legacy path's protections remain unchanged.
- Optional browser rehearsal from download-site: set `PLAYWRIGHT_ENTRY` to the installed Playwright JS entry and run `bun test/twin-inline-setup.browser.ts` (a standalone fixture script). It checks a trusted cross-site frame, desktop-width ancestor isolation, phone layout, rebranding and a real form POST through the test installer. Nothing calls a real provider.
