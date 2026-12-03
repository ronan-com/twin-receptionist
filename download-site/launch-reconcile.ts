/** A dry-run planner over stable references only. */
export type AgencyRef = { id: number; active: boolean; reports: boolean };
export type PortalRef = { id: string };
export type AgencyLink = { portalId: string; sageId: number; source: "existing" | "reviewed" };
export const twinIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
type Issue = { reason: string; portalId?: string; sageId?: number };

export function reconcileAgencies(sage: AgencyRef[], portal: PortalRef[], links: AgencyLink[]) {
  const issues: Issue[] = [];
  const blockedTwin = new Set<string>();
  const blockedSage = new Set<number>();
  const reasons = new Set<string>();
  function problem(reason: string, portalId?: string, sageId?: number) {
    const key = JSON.stringify([reason, portalId, sageId]);
    if (!reasons.has(key)) issues.push({ reason, portalId, sageId });
    reasons.add(key);
    if (portalId !== undefined) blockedTwin.add(portalId);
    if (sageId !== undefined) blockedSage.add(sageId);
  }

  const agencies = new Map<number, AgencyRef>();
  const buyers = new Set<string>();
  for (const agency of sage) {
    if (!Number.isSafeInteger(agency.id) || agency.id <= 0) problem("invalid agency ID in Sage snapshot", undefined, agency.id);
    if (agencies.has(agency.id)) problem("duplicate agency ID in Sage snapshot", undefined, agency.id);
    agencies.set(agency.id, agency);
  }
  for (const buyer of portal) {
    const id = typeof buyer.id === "string" ? buyer.id.toLowerCase() : "";
    if (!twinIdPattern.test(id)) problem("invalid buyer ID in Twin snapshot", id);
    if (buyers.has(id)) problem("duplicate buyer ID in Twin snapshot", id);
    buyers.add(id);
  }

  const duplicateAgencies = new Set(blockedSage);
  const duplicateBuyers = new Set(blockedTwin);
  // Inspect both ends of EVERY edge, including edges to missing, revoked or demo records.
  // An inactive edge still reserves its Twin ID and cannot be replaced by a reviewed edge.
  const byTwin = new Map<string, AgencyLink>();
  const bySage = new Map<number, string>();
  const normalized = links.map(l => {
    // SQLite permits NULL in some older TEXT PRIMARY KEY tables. Report the Sage ID
    // without echoing malformed legacy data into a reconciliation report.
    const valid = typeof l.portalId === "string" && twinIdPattern.test(l.portalId);
    if (!valid) problem("invalid Twin ID on agency link", undefined, l.sageId);
    return { ...l, portalId: valid ? l.portalId.toLowerCase() : "" };
  });
  for (const link of normalized) {
    const { portalId, sageId } = link;
    if (duplicateAgencies.has(sageId) || duplicateBuyers.has(portalId)) problem("ambiguous snapshot record", portalId, sageId);
    if (link.source !== "existing" && link.source !== "reviewed") problem("unverified agency link", portalId, sageId);
    if (!buyers.has(portalId) || !agencies.get(sageId)?.active) problem("agency link references a missing or inactive record", portalId, sageId);
    const previous = byTwin.get(portalId);
    const other = bySage.get(sageId);
    if (previous && previous.sageId !== sageId) {
      problem("conflicting stable IDs", portalId, previous.sageId);
      problem("conflicting stable IDs", portalId, sageId);
    }
    if (other !== undefined && other !== portalId) {
      problem("conflicting stable IDs", other, sageId);
      problem("conflicting stable IDs", portalId, sageId);
    }
    if (!previous || link.source === "existing") byTwin.set(portalId, link);
    bySage.set(sageId, portalId);
  }
  const matches = [...byTwin.values()].filter(l => !blockedTwin.has(l.portalId) && !blockedSage.has(l.sageId));
  const unmatchedSage = sage.filter(a => a.active && !bySage.has(a.id) && !blockedSage.has(a.id)).map(a => a.id);
  const unmatchedTwin = [...buyers].filter(id => !byTwin.has(id) && !blockedTwin.has(id));
  const notReporting = sage.filter(a => a.active && !a.reports).map(a => a.id);
  return { matches, unmatchedSage, unmatchedTwin, notReporting, issues, problems: [...new Set(issues.map(i => i.reason))],
    ready: !issues.length && !unmatchedSage.length && !unmatchedTwin.length && !notReporting.length };
}
