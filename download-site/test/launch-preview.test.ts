import { expect, test } from "bun:test";
import { launchPreviewPath, launchPreviewRoute } from "../launch-preview";

const base = "https://fixture.example.test";
function request(path: string, init?: RequestInit) {
  return launchPreviewRoute(new Request(base + path, init));
}

test("the fictional tour is standalone, deterministic and contains its fixed internal pages only", async () => {
  const paths = ["", "/website", "/software", "/sales", "/checks"];
  const expected = ["3 of 7 checks complete", "sample-agency.example.test", "Fictional conversation", "Example prospect tracker", "End-to-end call"];
  for (let i = 0; i < paths.length; i++) {
    const response = request(launchPreviewPath + paths[i])!;
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("content-security-policy")).toContain("form-action 'none'");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.text();
    expect(body).toContain(expected[i]);
    expect(body).toContain('aria-current="page"');
    expect(body).toContain("fictional agency");
    expect(body).not.toMatch(/<form|<script|<iframe|\bsrc=/i);
    const destinations = [...body.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
    for (const href of destinations) expect(paths.map(path => launchPreviewPath + path)).toContain(href);
    expect(await request(launchPreviewPath + paths[i])!.text()).toBe(body);
  }
});

test("preview never reads or reflects user input and rejects other routes or mutations", async () => {
  const result = request(launchPreviewPath + "?buyer=private-fixture&name=%3Cscript%3E", {
    headers: { Cookie: "bp_sid=private-fixture", Authorization: "Bearer fixture-secret" },
  })!;
  expect(await result.text()).not.toMatch(/private-fixture|fixture-secret|<script>/);
  expect(result.headers.get("set-cookie")).toBeNull();
  const unknown = request(launchPreviewPath + "/private-fixture")!;
  expect(unknown.status).toBe(404);
  expect(await unknown.text()).not.toContain("private-fixture");
  expect(request("/buyer")).toBeNull();
  expect(request("/launch-preview-other")).toBeNull();
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const denied = request(launchPreviewPath + "/checks", { method })!;
    expect(denied.status).toBe(405);
    expect(denied.headers.get("set-cookie")).toBeNull();
    expect(denied.headers.get("allow")).toBe("GET, HEAD");
  }
  const head = request(launchPreviewPath + "/website", { method: "HEAD" })!;
  expect(head.status).toBe(200);
  expect(await head.text()).toBe("");
});
