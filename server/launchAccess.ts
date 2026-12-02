import { createHash, randomBytes } from "node:crypto";
import { appUrl, sessionCookie, sessionFrom, singleAgency, startSession, type Ctx } from "./accounts";
import { sql } from "./db";

const portal = "https://twin-technologies-business-launch-l4ljql.v2.appdeploy.ai";
const cookie = "__Host-launch-pkce";
const shape = /^[A-Za-z0-9_-]{43}$/;
const digest = (input: string) => createHash("sha256").update(input).digest("hex");
const owner = (ctx: Ctx | null) => Boolean(ctx && ctx.role === "owner" && ctx.org && !ctx.viewing && !ctx.user.platformAdmin);
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const fail = (text: string, status: number) => new Response(text, {status,headers:{...headers,"Content-Type":"text/plain; charset=utf-8"}});
function redirect(location: string, cookies: string[] = []) {
  const h = new Headers({...headers, Location:location});
  for (const value of cookies) h.append("Set-Cookie", value);
  return new Response(null, {status:303,headers:h});
}
const browserCookie = (v: string, seconds: number) => cookie+"="+v+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age="+seconds;
function canonicalOrigin(req: Request) {
  try { if (!process.env.PUBLIC_URL) return ""; const u = new URL(appUrl(req)); return u.protocol === "https:" && !u.username && !u.password ? u.origin : ""; } catch {return "";}
}

export async function launchAccess(req: Request, url: URL, request: typeof fetch = fetch): Promise<Response | null> {
  const fromPortal = req.method === "GET" && !url.pathname.startsWith("/api/") && url.searchParams.get("launch_portal") === "1";
  if (!fromPortal && !url.pathname.startsWith("/api/launch-access/")) return null;
  const origin = canonicalOrigin(req);
  if (!singleAgency() || !origin) return fromPortal ? null : fail("Launch portal sign-in is unavailable on this installation.", 404);
  const ctx = await sessionFrom(req);
  const connecting = url.pathname === "/api/launch-access/connect" && req.method === "POST";
  if (fromPortal || connecting || (url.pathname === "/api/launch-access/start" && req.method === "GET")) {
    if (connecting && (req.headers.get("origin") !== origin || !owner(ctx))) return fail("Open this from the owner's account settings.", 403);
    if (!connecting && ctx) {
      if (!owner(ctx)) return fail("A different account is open. Sign out of it before opening your agency as owner.", 409);
      return redirect("/admin");
    }
    if (!connecting) {
      const [paired] = await sql`select 1 from launch_owner_links limit 1`;
      if (!paired) return fromPortal ? null : fail("Open your private setup first, then link the launch portal in Settings → Account.", 409);
    }
    const state = randomBytes(32).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    await sql`delete from launch_owner_flows where expires_at <= now()`;
    await sql`insert into launch_owner_flows (id,challenge,session_hash,expires_at) values (${digest(state)},${challenge},${connecting ? ctx!.tokenHash : null},now()+interval '8 minutes')`;
    const params = new URLSearchParams({origin,state,challenge});
    return redirect(portal+"/#/business/agency-sign-in?"+params.toString(), [browserCookie(state+"."+verifier, 480)]);
  }
  if (url.pathname !== "/api/launch-access/return" || req.method !== "GET") return fail("Unknown sign-in action.", 404);
  const state = url.searchParams.get("state") || "", code = url.searchParams.get("code") || "";
  const pair = (req.headers.get("cookie") || "").split(/;\s*/).find(x => x.startsWith(cookie+"="))?.slice(cookie.length+1).split(".");
  if (!shape.test(state) || !shape.test(code) || pair?.[0] !== state || !shape.test(pair?.[1] || "")) return fail("Your sign-in expired. Open your agency dashboard again.", 403);
  const verifier = pair![1], challenge = createHash("sha256").update(verifier).digest("base64url");
  const [flow] = await sql`delete from launch_owner_flows where id=${digest(state)} and challenge=${challenge} and expires_at > now() returning session_hash`;
  if (!flow || (flow.session_hash && (!owner(ctx) || flow.session_hash !== ctx?.tokenHash))) return fail("Open your dashboard and start sign-in again.", 403);
  let identity: {origin?:string;buyerId?:string;subject?:string;email?:string};
  try {
    const response = await request(portal+"/api/integration/dashboard-exchange", {method:"POST",headers:{"Content-Type":"application/json"},redirect:"error",signal:AbortSignal.timeout(8000),body:JSON.stringify({origin,code,verifier})});
    if (!response.ok) return fail("This sign-in has expired or the workspace has changed. Start again from your dashboard.", 403);
    identity = await response.json();
  } catch { return fail("Could not reach your launch portal. Please start sign-in again.", 503); }
  if (identity?.origin !== origin || typeof identity.subject !== "string" || !identity.subject || typeof identity.buyerId !== "string" || !identity.buyerId) return fail("The portal could not verify your account.", 403);
  if (flow.session_hash) {
    if (ctx!.user.email.toLowerCase() !== identity.email?.toLowerCase()) return fail("Use the same owner email for the invitation and agency dashboard.", 403);
    await sql`insert into launch_owner_links (user_id,org_id,buyer_id,subject) values (${ctx!.user.id},${ctx!.org!.id},${identity.buyerId},${identity.subject}) on conflict do nothing`;
  }
  const [link] = await sql`select l.user_id,l.org_id from launch_owner_links l join memberships m on m.org_id=l.org_id and m.user_id=l.user_id and m.role='owner' where l.buyer_id=${identity.buyerId} and l.subject=${identity.subject}`;
  if (!link || (ctx && (ctx.user.id !== link.user_id || ctx.org?.id !== link.org_id || !owner(ctx)))) return fail("This portal account is not linked to the agency owner. Open Settings → Account from your private setup.", 403);
  const session = await startSession(link.user_id, link.org_id);
  return redirect("/admin", [sessionCookie(req,session),browserCookie("",0)]);
}

