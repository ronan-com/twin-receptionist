// Intentionally independent of the installer, buyer session, content store and demo app.
// This public walkthrough is a fictional read-only tour, not an actual demo installation.
export const launchPreviewPath = "/launch-preview";
const base = launchPreviewPath;
const business = "Sample Reception Agency";
const links = [
  ["", "Launch overview"],
  ["/website", "Website preview"],
  ["/software", "Software demonstration"],
  ["/sales", "Sales resources"],
  ["/checks", "Launch checks"],
] as const;
const pageTitle = (path: string) => links.find(([suffix]) => path === base + suffix)?.[1];
const tour = (path: string) => `<nav aria-label="Preview tour">${links.map(([suffix, title]) =>
  `<a href="${base + suffix}"${path === base + suffix ? ' aria-current="page"' : ""}>${title}</a>`).join("")}</nav>`;
const jump = (suffix: typeof links[number][0], name: string) => `<a class="button" href="${base + suffix}">${name}</a>`;
const sections: Record<string, string> = {
  "": `<section><p class="eyebrow">Launch overview · fictional agency</p><h2>${business}</h2>
    <p>Explore how a prepared agency progresses from branding and website to software setup and a verified launch.</p>
    <label for="progress">Illustrative launch progress — 3 of 7 checks complete</label>
    <progress id="progress" value="3" max="7">3 of 7</progress>
    <dl><dt>Brand</dt><dd>Sample Reception Agency</dd><dt>Website</dt><dd>Preview design · not published</dd>
      <dt>Domain</dt><dd>sample-agency.example.test · not assigned</dd>
      <dt>Software</dt><dd>Example setup in progress · no installation</dd></dl>
    ${jump("/website", "Explore the sample website")}</section>`,
  "/website": `<section><p class="eyebrow">Illustrative website · not publicly published</p>
    <h2>Personalized website design</h2><p>In a real launch the agency's approved brand, service details and contact information belong on its public website. This fixed fictional example has no contact destination, sign-up or publishing controls.</p>
    <div class="website"><p><strong>${business}</strong></p><h3>Give every caller a helpful first response.</h3>
      <p>Example AI reception for appointment-based businesses: answer routine questions, capture messages and handle booking requests.</p>
      <div class="tiles"><div><b>Answer</b><p>Sample caller enquiries</p></div><div><b>Schedule</b><p>Illustrative appointment request</p></div><div><b>Follow up</b><p>Example message summary</p></div></div>
      <p><strong>Contact and demo buttons:</strong> preview only — not connected.</p></div>
    <p>Example address: sample-agency.example.test (not a real link)</p>
    ${jump("/software", "Explore the software example")}</section>`,
  "/software": `<section><p class="eyebrow">Illustrative dashboard · no software session</p><h2>Software demonstration</h2>
    <div class="tiles"><div><b>1 example call</b><p>Fictional conversation</p></div><div><b>1 example booking</b><p>Fictional calendar event</p></div><div><b>1 message</b><p>Fictional summary</p></div></div>
    <h3>Example call</h3><dl><dt>Caller</dt><dd>Is there an appointment on Thursday?</dd><dt>Receptionist</dt><dd>In this example, a Thursday 10:30 slot is available.</dd><dt>Caller</dt><dd>That works, thank you.</dd><dt>Example outcome</dt><dd>Request recorded; sample confirmation prepared.</dd></dl>
    <p>No call, booking, provider connection or dashboard session was created. Live software requires an authorized buyer account and installation.</p>
    ${jump("/sales", "Explore sample sales resources")}</section>`,
  "/sales": `<section><p class="eyebrow">Public sample · no private buyer resources</p><h2>Sales resources</h2>
    <h3>Example outreach</h3><p>Hi, I'm with a sample reception service. Would you like a demonstration of how a receptionist could help handle routine enquiries and appointment requests?</p>
    <h3>Example prospect tracker</h3><div class="table-scroll"><table><thead><tr><th>Business</th><th>Stage</th><th>Next action</th></tr></thead><tbody><tr><td>Fictional Clinic</td><td>Example only</td><td>Discuss booking needs</td></tr></tbody></table></div>
    <h3>Example demo conversation</h3><ol><li>Ask how the business handles unanswered calls.</li><li>Show a sample conversation and calendar outcome.</li><li>Agree what a real trial would verify.</li></ol>
    <h3>Sample package planning</h3><p>Choose services, estimate usage and agree billing terms with the customer. Actual agency price offers and private templates are not part of this walkthrough.</p>
    <p>No lead list, private sales kit, live pricing publication or payment link is available here.</p>
    ${jump("/checks", "Explore the launch checklist")}</section>`,
  "/checks": `<section><p class="eyebrow">Illustrative progress · no verification performed</p><h2>Launch checks</h2>
    <p>The fictional scenario has three completed example checks. A real launch requires the assigned operator to verify its own evidence.</p>
    <ol class="checks"><li><strong>Example complete</strong> — Owner can access software</li>
    <li><strong>Example complete</strong> — Receptionist configuration reviewed</li>
    <li><strong>Example complete</strong> — Telephone number reviewed</li>
    <li><strong>Example pending</strong> — Calendar and bookings</li>
    <li><strong>Example pending</strong> — Customer payments</li>
    <li><strong>Example pending</strong> — Customer setup</li>
    <li><strong>Example pending</strong> — End-to-end call</li></ol>
    <p>No launch status or buyer record changes while exploring this sample.</p>${jump("", "Back to overview")}</section>`,
};
const css = `*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#152238;background:#f1f5f9}
main{max-width:900px;margin:auto;padding:24px}header,section{background:white;border:1px solid #cbd5e1;border-radius:14px;padding:22px;margin:0 0 16px}
h1,h2,h3{line-height:1.2;margin-top:0}.eyebrow{color:#36566b;font-size:14px;font-weight:700;letter-spacing:.02em}
nav{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}a{color:#065467}nav a,.button{display:inline-block;padding:10px 14px;border-radius:8px;border:1px solid #93a5b7;background:white;text-decoration:none;font-weight:600}
nav a[aria-current]{background:#d9eeed;border-color:#27776e;color:#164a44}.button{background:#164a44;color:white;border-color:#164a44}
a:focus-visible{outline:3px solid #0a6094;outline-offset:3px}progress{display:block;width:100%;height:22px;accent-color:#26756d}dt{font-weight:700}dd{margin:0 0 10px}.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:18px 0}
.tiles>div,.website{border:1px solid #cbd5e1;border-radius:10px;padding:16px;background:#f8fafc}.website h3{font-size:clamp(22px,4vw,34px)}
.table-scroll{overflow:auto}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #cbd5e1;padding:9px;text-align:left}.checks li{padding:9px 0}footer{color:#426071;font-size:14px}
@media(max-width:480px){main{padding:12px}header,section{padding:16px}nav a{flex:1 1 45%;text-align:center}}`;
const headers = {
  "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
};

/** Return null outside the dedicated preview namespace. Never touch storage, sessions, network or other routes. */
export function launchPreviewRoute(req: Request, path = new URL(req.url).pathname): Response | null {
  if (path !== base && !path.startsWith(base + "/")) return null;
  if (req.method !== "GET" && req.method !== "HEAD")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
  const title = pageTitle(path);
  const status = title ? 200 : 404;
  const content = title ? sections[path.slice(base.length)] : '<section><h2>Preview page not found</h2><p>Choose one of the sample tour steps above.</p></section>';
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title ?? "Preview not found"} · Fictional launch tour</title><style>${css}</style></head>
    <body><main><header><p class="eyebrow">Guided buyer preview</p><h1>Explore a fictional agency</h1><p>This is a read-only public sample. It is not your account, an actual agency or a live installer. Nothing here creates a login, changes a record or connects a provider.</p></header>
    ${tour(path)}${content}<footer>Sample content only · no account or live services</footer></main></body></html>`;
  return new Response(req.method === "HEAD" ? null : body, { status, headers });
}
