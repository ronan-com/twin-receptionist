// Only the original per-installation, direction-specific Sage keys qualify.
// PUBLIC_URL and SUPPORT_SYNC_URL are installer settings, never browser input.
export function buyerPortalConfig() {
  if (process.env.UNIFIED_BUYER_PORTAL !== "1") return null;
  const callKey = process.env.SUPPORT_CALL_TOKEN ?? "";
  const syncKey = process.env.SUPPORT_SYNC_TOKEN ?? "";
  if (!/^sc_[A-Za-z0-9_-]{43}$/.test(callKey) || !/^st_[A-Za-z0-9_-]{43}$/.test(syncKey)) return null;
  try {
    const app = new URL(process.env.PUBLIC_URL ?? "");
    const sage = new URL(process.env.SUPPORT_SYNC_URL ?? "");
    if ([app, sage].some(u => u.protocol !== "https:" || u.username || u.password || u.search || u.hash)) return null;
    if (app.pathname !== "/" || sage.pathname !== "/api/sync" || app.origin === sage.origin) return null;
    return { audience: app.origin, host: app.host, issuer: sage.origin, callKey, syncKey };
  } catch {
    return null;
  }
}
