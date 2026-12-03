// Sales materials migrated from Twin's v37 SalesKit. Downloads are rendered for the signed-in buyer.
import { esc } from "./pages";
import { outreachWalkthrough } from "./training";

const csv = (rows: string[][]) => '\uFEFF' + rows.map(row =>
  row.map(value => '"' + value.replace(/"/g, '""') + '"').join(',')
).join('\r\n');

const prospectHeaders = [
  'Business', 'Industry', 'City / region', 'Website', 'Published business email',
  'Business phone', 'Source URL', 'Date verified', 'Reason to contact',
  'Permission / relevance notes', 'Do not contact'
];

const trackerHeaders = [
  'Business', 'Contact channel', 'Date contacted', 'Status', 'Last response',
  'Next follow-up', 'Demo date', 'Quoted monthly price', 'Outcome', 'Notes'
];

const pricingHeaders = [
  'Customer', 'Monthly platform cost', 'Monthly phone cost', 'Other monthly cost',
  'Monthly support time cost', 'Total cost', 'Quoted monthly price', 'Estimated monthly profit'
];

const days = [
  'Practise the receptionist demo and make a test call.',
  'Choose one industry and shortlist 30 relevant businesses.',
  'Research each business and send a few personalised introductions.',
  'Respond to enquiries, respect opt-outs and continue relevant outreach.',
  'Run demonstrations and ask questions about missed calls and bookings.',
  'Follow up with interested prospects and agree a clear next step.',
  'Review your tracker, results and priorities for next week.'
];

function materials(brand: string) {
  const outreach = [
    ['Introduction email', `Subject: A quick question about calls at [business name]\n\nHi [name],\nI noticed [specific relevant observation]. I run ${brand}, and help businesses answer enquiries and handle bookings when their team is busy. Would a short demonstration of how this could work for [business name] be useful?\n\nThanks,\n[your name], ${brand}\nIf this is not relevant, let me know and I won't follow up.`],
    ['Direct message', `Hi [name], I noticed [specific observation] about your business. I'm with ${brand} and help with missed calls and appointment enquiries. Would you like to see a quick example? No worries if not.`],
    ['Phone introduction', `Hi, this is [your name] from ${brand}. Is now a good time for a quick question? We help service businesses handle enquiries when staff are busy. How do you currently manage missed calls or bookings after hours?`],
    ['Follow-up', `Hi [name], just checking whether a short receptionist demo would be useful. Happy to send a sample or answer a question. If not, no problem; I won't keep following up.`],
  ];
  const demo = 'Ask what happens during missed calls or after hours, what the busiest enquiry types are, and how bookings are currently handled. Demonstrate with a sample business and show a test call, realistic answers, booking flow and escalation. Confirm what is and is not supported. Ask whether they would like a written quote and agree the next step.';
  const objections = [
    ['Will AI sound robotic?', 'Offer a real demonstration. Let the customer judge the voice and experience rather than making claims you cannot prove.'],
    ['What if it gets something wrong?', 'Show fallback and escalation. Explain that you will test approved answers, hours, bookings and handoffs before launch.'],
    ['Will it replace my receptionist?', 'Position it as overflow or after-hours support, not a promise to replace their team.'],
    ['How much does it cost?', 'Explain the monthly package, included usage and any variable charges clearly. Offer a written quote.'],
  ];
  const onboarding = 'Customer onboarding checklist\n\nBusiness name:\nBusiness contact:\nApproved greeting and pronunciation:\nOpening hours and holidays:\nServices and approved answers:\nBooking rules and calendar access:\nEscalation contact and rules:\nPrivacy and recording disclosures:\nAgreed pricing, usage and support terms:\nBilling contact and start date:\nTest calls passed:\nTest bookings passed:\nCustomer approval to go live:\n';
  return { outreach, demo, objections, onboarding };
}

export function salesDownloads(brand: string): Record<string, { label: string; body: string }> {
  const { outreach, demo, objections, onboarding } = materials(brand);
  return {
    "prospect-list.csv": { label: "Prospect list", body: csv([prospectHeaders, prospectHeaders.map(() => "")]) },
    "sales-tracker.csv": { label: "Sales tracker", body: csv([trackerHeaders, trackerHeaders.map(() => "")]) },
    "pricing-worksheet.csv": { label: "Pricing worksheet", body: csv([pricingHeaders, ["", "", "", "", "", "=SUM(B2:E2)", "", "=G2-F2"]]) },
    "outreach-templates.txt": { label: "Outreach scripts", body: outreach.map(([title, script]) => title + "\n" + script).join("\n\n---\n\n") },
    "demo-and-objections.txt": { label: "Sales demo and objections", body: "Sales demonstration\n" + demo + "\n\n" + objections.map(([q, a]) => q + "\n" + a).join("\n\n") },
    "customer-onboarding.txt": { label: "Customer onboarding checklist", body: onboarding },
  };
}

export function salesKitPage(brand: string): string {
  const { demo, objections } = materials(brand);
  const descriptions: Record<string, string> = {
    "prospect-list.csv": "Build your own verified business contact list",
    "sales-tracker.csv": "Track replies, demos, quotes and follow-ups",
    "pricing-worksheet.csv": "Calculate cost and estimated monthly profit",
    "outreach-templates.txt": "Email, direct message, phone and follow-up templates",
    "demo-and-objections.txt": "Discovery questions and responses",
    "customer-onboarding.txt": "Collect the information needed for a safe launch",
  };
  const links = Object.entries(salesDownloads(brand)).map(([file, item]) => `<li><a href="/buyer/sales-kit/${file}" download>${esc(item.label)} (${file.endsWith(".csv") ? "CSV" : "TXT"})</a><br><small>${esc(descriptions[file])}</small></li>`).join("");
  const steps = [
    ["Choose who to help.", "Start with one industry. Think of businesses that receive calls, take bookings or miss enquiries, such as clinics, childcare centres or trades."],
    ["Show them what it can do.", "Create a sample client in your agency dashboard. Configure the greeting, opening hours and booking flow, and make a test call."],
    ["Find and speak to customers.", "Find relevant businesses, explain the benefit in a personal message, and offer a short demonstration."],
    ["Bring your first customer onboard.", "Agree on a price that covers ongoing costs and time, confirm service terms, add the business and test the receptionist before going live."],
  ];
  return `<section class="card"><h2>Your first customer</h2><p>You don't need to know everything to get started. Here's a simple path to selling your AI receptionist service.</p><p><a href="/buyer">Back to buyer portal</a></p></section>
  ${outreachWalkthrough(true)}
  <section class="card"><h2>Downloads</h2><p>Use these templates at your own pace to find and support your first customer.</p><ul>${links}</ul>
  <details><summary>Where do I find leads?</summary><p>Choose an industry that takes phone enquiries or appointments. Look at public business directories, business websites and current receptionist job adverts. Record the business's published contact details, source, date checked and reason it is a relevant lead. The prospect sheet is a blank template, not a pre-verified lead database. Respect applicable marketing rules and opt-outs; don't send bulk or irrelevant messages.</p></details>
  <details><summary>Run a demonstration and close</summary><p>${esc(demo)}</p></details>
  <details><summary>Handle common objections</summary>${objections.map(([q,a]) => `<p><strong>${esc(q)}</strong><br>${esc(a)}</p>`).join("")}</details>
  <details><summary>Your first seven days</summary><ol>${days.map((d,i) => `<li><strong>Day ${i+1}</strong> · ${esc(d)}</li>`).join("")}</ol></details>
  <p>Before accepting payment, agree scope, usage, service terms, billing, privacy and support in writing. Test calls and bookings before launch, and get customer approval.</p></section><section class="card"><h2>Find customers: four steps</h2>
  ${steps.map(([title, detail]) => `<details><summary>${esc(title)}</summary><p>${esc(detail)}</p></details>`).join("")}
  <details><summary>What do I say to a business?</summary><p>Hi, I’m with ${esc(brand)}. We help businesses answer customer calls and book appointments when their team is busy. I thought this might be useful for your business. Would you be open to a quick demonstration?</p></details>
  <details><summary>How do I price my service?</summary><p>Start with <a href="/buyer/packages">your sales packages</a> and check that the price covers your software, call costs and time. Explain exactly what calls, bookings and support the customer receives.</p></details>
  <details><summary>Before taking your first payment</summary><p>Check that your business registration, invoicing and payment arrangements, service terms and privacy information are appropriate for where you operate. Test the service and understand your ongoing costs.</p></details>
  <p><a href="/buyer/training">View training guides</a></p></section>`;
}
