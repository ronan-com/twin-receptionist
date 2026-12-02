import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { migrate, sql } from "./db";
import { sessionCookie, sessionFrom, startSession } from "./accounts";
import { launchAccess } from "./launchAccess";

test("the linked buyer returns as the agency owner without setting a separate password", async () => {
  const saved = {single: process.env.SINGLE_AGENCY, url: process.env.PUBLIC_URL};
  const origin = "https://standalone.example", user = randomUUID(), org = randomUUID();
  const email = user + "@example.test", buyerId = randomUUID(), subject = randomUUID();
  const request = (path: string, method: string, cookie = "") => new Request(origin + path, {method, headers: {origin, cookie, "x-forwarded-proto": "https"}});
  const exchange = (async (endpoint: string | URL | Request, options?: RequestInit) => {
    expect(String(endpoint)).toEndWith("/api/integration/dashboard-exchange");
    const proof = JSON.parse(String(options?.body));
    expect(proof.origin).toBe(origin);
    expect(proof.verifier).toHaveLength(43);
    return Response.json({origin, buyerId, subject, email});
  }) as typeof fetch;
  process.env.SINGLE_AGENCY = "1";
  process.env.PUBLIC_URL = origin;
  try {
    await migrate();
    await sql`insert into users(id,email,name,password_hash,password_unset) values (${user},${email},'Owner','test-only',true)`;
    await sql`insert into orgs(id,name) values (${org},'Launch sign-in test')`;
    await sql`insert into memberships(org_id,user_id,role) values (${org},${user},'owner')`;
    const session = await startSession(user, org, {firstLogin: true});
    const native = sessionCookie(request("/", "GET"), session).split(";")[0];
    for (const link of [true, false]) {
      const entry = request(link ? "/api/launch-access/connect" : "/?launch_portal=1", link ? "POST" : "GET", link ? native : "");
      const first = await launchAccess(entry, new URL(entry.url), exchange);
      expect(first?.status).toBe(303);
      const browser = first!.headers.get("set-cookie")!.split(";")[0];
      const redirect = new URL(first!.headers.get("location")!);
      expect(redirect.hash).toStartWith("#/business/agency-sign-in?");
      const params = new URLSearchParams(redirect.hash.split("?")[1]);
      const callback = request("/api/launch-access/return?state="+params.get("state")+"&code="+"a".repeat(43), "GET", [browser, link ? native : ""].filter(Boolean).join("; "));
      const result = await launchAccess(callback, new URL(callback.url), exchange);
      expect(result?.status).toBe(303);
      const signedIn = await sessionFrom(request("/", "GET", result!.headers.getSetCookie()[0].split(";")[0]));
      expect(signedIn?.user.id).toBe(user);
      expect(signedIn?.role).toBe("owner");
      expect((await launchAccess(callback, new URL(callback.url), exchange))?.status).toBe(403);
    }
  } finally {
    await sql`delete from orgs where id=${org}`;
    await sql`delete from users where id=${user}`;
    if (saved.single === undefined) delete process.env.SINGLE_AGENCY; else process.env.SINGLE_AGENCY = saved.single;
    if (saved.url === undefined) delete process.env.PUBLIC_URL; else process.env.PUBLIC_URL = saved.url;
  }
});
