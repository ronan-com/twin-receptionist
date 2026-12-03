import { CODE_RE } from "./lib";
import { csrfOk, newSessionId } from "./store";

export const TWIN_PORTAL_ORIGIN = "https://twin-technologies-business-launch-l4ljql.v2.appdeploy.ai";
export const TWIN_SETUP_ORIGIN = "https://setup.13-211-218-61.sslip.io";

export type TwinInline = { code: string; path: string; parent: string; formSession?: string };

export function twinInlineRequest(req: Request, options: { mock: boolean; fixtureParent?: string }): TwinInline | null {
  const url = new URL(req.url);
  const match = /^\/twin\/setup\/([A-Za-z0-9_-]+)(\/(?:status|chat|a\/[a-z-]{2,40}))?\/?$/.exec(url.pathname);
  if (!match || !CODE_RE.test(match[1])) return null;
  const suffix = match[2] || "";
  const read = req.method === "GET" || req.method === "HEAD";
  if (suffix === "" || suffix === "/status") { if (!read) return null; }
  else if (req.method !== "POST") return null;
  // Only the dedicated, public setup hostname may offer the embedded route.
  // A separate loopback-only override is used by the cross-site browser fixture.
  const host = req.headers.get("host")?.toLowerCase() ?? url.host;
  let parent = TWIN_PORTAL_ORIGIN;
  if (host !== new URL(TWIN_SETUP_ORIGIN).host) {
    if (!options.mock || !/^(?:127\.0\.0\.1|localhost):[1-9]\d{0,4}$/.test(host) ||
        !/^http:\/\/(?:127\.0\.0\.1|localhost):[1-9]\d{0,4}$/.test(options.fixtureParent ?? "")) return null;
    parent = options.fixtureParent!;
  }
  return { code: match[1], path: "/setup/" + match[1] + suffix, parent };
}

// The private code is still checked for every installer request. The embedded form
// has no ambient credentials and does not set a third-party cookie. Its separate,
// short-lived nonce is included in the existing buyer-bound HMAC; all writes also
// retain the installer Origin check. The legacy cookie and CSRF rules are unchanged.
const formLifetimeSeconds = 3600;
export function newTwinFormSession(now = Date.now()) {
  return "i" + Math.floor(now / 1000) + "." + newSessionId();
}
export function verifyTwinForm(code: string, value: string, now = Date.now()): string | null {
  const m = /^(i([0-9]{10})\.[A-Za-z0-9_-]{24})\.([A-Za-z0-9_-]{43})$/.exec(value);
  if (!m) return null;
  const age = Math.floor(now / 1000) - Number(m[2]);
  return age >= 0 && age < formLifetimeSeconds && csrfOk(m[1], code, m[3]) ? m[1] : null;
}

function packToken(t: string | null, inline: TwinInline) {
  return t && inline.formSession && /^[A-Za-z0-9_-]{43}$/.test(t) ? inline.formSession + "." + t : null;
}

export function twinInlinePath(value: string, code: string): string {
  const path = "/setup/" + code;
  if (value === path || value.startsWith(path + "?") || value.startsWith(path + "#") || value.startsWith(path + "/"))
    return "/twin" + value;
  return value;
}

function topLevelLink(value: string, code: string): boolean {
  const path = "/setup/" + code;
  return value.startsWith(path + "/oauth/") || value === path + "/open" ||
    value === path + "/source" || (value.startsWith(path + "?") && value.includes("preview=dashboard")) || /^https?:\/\//i.test(value);
}

/** Opt in only this specific setup page. Never weaken headers on the original installer or other site pages. */
export function twinInlineResponse(response: Response, inline: TwinInline): Response {
  const headers = new Headers(response.headers);
  const location = headers.get("location");
  if (location) headers.set("location", twinInlinePath(location, inline.code));
  if (!/^text\/html\b/i.test(headers.get("content-type") ?? ""))
    return new Response(response.body, { status: response.status, headers });
  headers.delete("content-length");
  headers.delete("x-frame-options");
  const policy = headers.get("content-security-policy") ?? "default-src 'none'";
  headers.set("content-security-policy", policy.replace(/(?:^|;\s*)frame-ancestors\s+[^;]*/i, "").replace(/;\s*$/, "") + "; frame-ancestors " + inline.parent);
  headers.set("cache-control", "no-store");
  const rewriter = new HTMLRewriter()
    .on("head", { element(e) { e.append('<link rel="stylesheet" href="/twin-setup.css"><script src="/twin-setup.js" defer></script>', { html: true }); } })
    .on("body", { element(e) { e.setAttribute("data-twin-inline", ""); e.setAttribute("data-twin-parent", inline.parent); } })
    .on("a[href]", { element(e) {
      const href = e.getAttribute("href") ?? "";
      if (topLevelLink(href, inline.code)) {
        e.setAttribute("target", "_blank");
        e.setAttribute("rel", "noopener noreferrer");
      } else {
        const path = twinInlinePath(href, inline.code);
        if (path !== href) e.setAttribute("href", path);
      }
    } })
    .on("form[action]", { element(e) { const a = e.getAttribute("action"); if (a) e.setAttribute("action", twinInlinePath(a, inline.code)); } });
  rewriter.on('input[name="t"][value]', { element(e) { const t = packToken(e.getAttribute("value"), inline); if (t) e.setAttribute("value", t); } });
  rewriter.on("[data-t]", { element(e) { const t = packToken(e.getAttribute("data-t"), inline); if (t) e.setAttribute("data-t", t); } });
  for (const attr of ["data-status", "data-url", "data-dns-poll"]) rewriter.on(`[${attr}]`, { element(e) {
    const v = e.getAttribute(attr);
    if (v) e.setAttribute(attr, twinInlinePath(v, inline.code));
  } });
  return rewriter.transform(new Response(response.body, { status: response.status, headers }));
}
