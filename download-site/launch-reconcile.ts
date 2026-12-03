/** A dry-run planner over stable references only. This never creates, modifies, or guesses an agency. */
export type AgencyRef = { id: number; active: boolean; reports: boolean };
export type PortalRef = { id: string };
export type AgencyLink = { portalId: string; sageId: number; source: "existing" | "reviewed" };

export function reconcileAgencies(sage: AgencyRef[], portal: PortalRef[], links: AgencyLink[]) {
  const duplicateSage = duplicates(sage.map(a => a.id));
  const duplicatePortal = duplicates(portal.map(p => p.id));
  const problems = [
    ...(duplicateSage ? ["duplicate agency ID in Sage snapshot"] : []),
    ...(duplicatePortal ? ["duplicate buyer ID in Twin snapshot"] : []),
  ];
  if (sage.some(a => !Number.isSafeInteger(a.id) || a.id <= 0)) problems.push("invalid agency ID in Sage snapshot");
  if (portal.some(p => typeof p.id !== "string" || !uuid.test(p.id))) problems.push("invalid buyer ID in Twin snapshot");
  const byAgency = new Map(sage.map(s => [s.id, s]));
  const byBuyer = new Map(portal.map(p => [p.id, p]));
  const candidates = new Map<string, AgencyLink>();
  const used = new Map<number, string>();
  for (const l of links) {
    if (l.source !== "existing" && l.source !== "reviewed") {
      problems.push("unverified agency link"); continue;
    }
    const agency = byAgency.get(l.sageId);
    if (!byBuyer.has(l.portalId) || !agency?.active) {
      problems.push("agency link references a missing or inactive record"); continue;
    }
    const otherBuyer = used.get(l.sageId);
    const otherAgency = candidates.get(l.portalId);
    if ((otherBuyer && otherBuyer !== l.portalId) || (otherAgency && otherAgency.sageId !== l.sageId)) {
      problems.push("conflicting stable IDs"); continue;
    }
    if (!otherAgency || l.source === "existing") candidates.set(l.portalId, l);
    used.set(l.sageId, l.portalId);
  }
  const matches = problems.length ? [] : [...candidates.values()];
  const matchedSage = new Set(matches.map(m => m.sageId));
  const matchedTwin = new Set(matches.map(m => m.portalId));
  const unmatchedSage = sage.filter(a => a.active && !matchedSage.has(a.id)).map(a => a.id);
  const unmatchedTwin = portal.filter(p => !matchedTwin.has(p.id)).map(p => p.id);
  const notReporting = sage.filter(a => a.active && !a.reports).map(a => a.id);
  return { matches, unmatchedSage, unmatchedTwin, notReporting, problems, ready: !problems.length && !unmatchedSage.length && !unmatchedTwin.length && !notReporting.length };
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function duplicates<T>(items: T[]) { return new Set(items).size !== items.length; }
