import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Bot, Building2, CalendarCheck, ChevronRight, CreditCard, Phone, PhoneCall, Plug, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CallVolumeChart, ChartCard } from "@/components/app/Charts";
import { EmptyState, ErrorState, InitialsAvatar, Panel } from "@/components/app/primitives";
import { CallStatusBadge } from "@/components/app/StatusBadge";
import { GetStartedChecklist } from "@/components/onboarding/Checklist";
import { companyApi, getAdminAppointmentsLeads, getConsoleCalls } from "@/lib/api/console";
import { rangeKey } from "@/lib/app/queries";
import { fmtNumber, fmtPhone, fmtRelative } from "@/lib/app/format";
import { buildDailySeries, isInRange } from "@/lib/app/metrics";
import { CallSheet, useConsole } from "./-shared";
import "./-agency-home.css";

export function AgencyHome() {
  const { ws, orgName, readOnly } = useConsole();
  const range = ws.range;
  const [callId, setCallId] = useState<string | null>(null);
  const companies = useQuery({ queryKey: ["console", "companies"], queryFn: companyApi.list });
  const calls = useQuery({ queryKey: ["console", "calls", rangeKey(range)], queryFn: () => getConsoleCalls(range), refetchInterval: 30_000 });
  const bookings = useQuery({ queryKey: ["console", "bookings-leads", rangeKey(range)], queryFn: () => getAdminAppointmentsLeads(range) });
  const customers = (companies.data ?? []).filter((c) => !c.is_demo);
  const voice = (calls.data ?? []).filter((c) => !c.business?.is_demo && isInRange(c.started_at, range.from, range.to) && (c.channel === "call" || c.channel === "web"));
  const confirmed = (bookings.data?.appointments ?? []).filter((a) => !a.business?.is_demo && a.status === "confirmed" && isInRange(a.created_at, range.from, range.to));
  const recent = voice.slice().sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at)).slice(0, 5);
  const series = buildDailySeries(voice, range.from, range.to, range.timezone);
  const stat = (q: { isError: boolean; isPending: boolean }, n: number) => q.isError ? "—" : q.isPending ? "…" : fmtNumber(n);

  return (
    <div className="agency-command" data-page="agency-home">
      <header className="agency-command-header">
        <div>
          <p className="agency-command-kicker">{orgName || "Your agency"}</p>
          <h1>Agency overview</h1>
          <p>Manage customer accounts and receptionists, and see what happened on their calls.</p>
        </div>
        {!readOnly && <Button asChild><Link to="/admin/clients" search={{ add: "1" } as never}><Plus className="mr-1.5 h-4 w-4" /> Add a customer</Link></Button>}
      </header>

      <nav className="agency-command-controls" aria-label="Agency controls">
        <Link to="/admin/receptionists"><Bot aria-hidden/><span><strong>Receptionists</strong><small>Voice, hours and routing</small></span><ChevronRight aria-hidden/></Link>
        <Link to="/admin/phone-numbers"><Phone aria-hidden/><span><strong>Phone numbers</strong><small>Manage lines and forwarding</small></span><ChevronRight aria-hidden/></Link>
        <Link to="/admin/connections"><Plug aria-hidden/><span><strong>Connected accounts</strong><small>Review service connections</small></span><ChevronRight aria-hidden/></Link>
        <Link to="/admin/billing"><CreditCard aria-hidden/><span><strong>Billing</strong><small>Client plans and payments</small></span><ChevronRight aria-hidden/></Link>
      </nav>

      <section className="agency-command-activity" aria-label="Agency activity">
        <div className="agency-command-section-head"><h2>Activity</h2><span>{range.label}</span></div>
        <div className="agency-command-metrics">
          <Link to="/admin/calls" className="panel agency-command-metric"><PhoneCall aria-hidden/><span>Calls</span><strong>{stat(calls, voice.length)}</strong></Link>
          <Link to="/admin/calls" search={{ view: "bookings" }} className="panel agency-command-metric"><CalendarCheck aria-hidden/><span>Confirmed bookings</span><strong>{stat(bookings, confirmed.length)}</strong></Link>
          <Link to="/admin/clients" className="panel agency-command-metric"><Building2 aria-hidden/><span>Customer accounts</span><strong>{stat(companies, customers.length)}</strong></Link>
        </div>
        {(calls.isError || bookings.isError || companies.isError) && <ErrorState message="Some activity couldn’t load." onRetry={() => { void calls.refetch(); void bookings.refetch(); void companies.refetch(); }}/>}
        {!calls.isError && !calls.isPending && <ChartCard className="agency-command-chart" title="Call activity" description={range.label} empty={voice.length === 0} height={196}>
          <CallVolumeChart data={series} primaryColor="var(--indigo)" secondaryColor="var(--primary-ink)" singleDay={range.days === 1}/>
        </ChartCard>}
      </section>

      <div className="agency-command-feeds">
        <Panel title="Recent calls" padded={false} actions={<Button asChild variant="ghost" size="sm"><Link to="/admin/calls">View all calls</Link></Button>}>
          {calls.isPending ? <p className="p-4 text-sm text-ink-muted">Loading calls…</p> : calls.isError ? <p className="p-4 text-sm text-ink-muted">Call history is unavailable.</p> : recent.length === 0 ? (
            <EmptyState compact icon={PhoneCall} title="No calls in this period" description="Once a receptionist takes a call, you can open its details here."/>
          ) : <ul className="divide-y divide-hairline">{recent.map((c) => <li key={c.id}>
            <button type="button" className="agency-command-feed-row row-hover" onClick={() => setCallId(c.id)}>
              <span className="agency-command-row-icon"><PhoneCall aria-hidden/></span>
              <span><strong>{c.contact?.full_name || fmtPhone(c.from_number) || "Unknown caller"}</strong><small>{c.business?.name || "Customer"} · {fmtRelative(c.started_at)}</small></span>
              <CallStatusBadge status={c.status}/>
            </button>
          </li>)}</ul>}
        </Panel>

        <Panel title="Customers" padded={false} actions={<Button asChild variant="ghost" size="sm"><Link to="/admin/clients">View all customers</Link></Button>}>
          {companies.isPending ? <p className="p-4 text-sm text-ink-muted">Loading customers…</p> : companies.isError ? <p className="p-4 text-sm text-ink-muted">Customer accounts are unavailable.</p> : customers.length === 0 ? (
            <EmptyState compact icon={Building2} title="No customer accounts yet" description="Add a customer to set up their receptionist and invite them to their dashboard."/>
          ) : <ul className="divide-y divide-hairline">{customers.slice(0, 5).map((c) => <li key={c.id}>
            <Link to="/admin/clients/$businessId" params={{ businessId: c.id }} className="agency-command-feed-row row-hover">
              <InitialsAvatar name={c.name} size={34}/>
              <span><strong>{c.name}</strong><small>{c.onboarding_pending ? "Waiting for setup" : fmtNumber(c.receptionists.length) + (c.receptionists.length === 1 ? " receptionist" : " receptionists")}</small></span>
              <ChevronRight aria-hidden className="h-4 w-4 text-ink-muted"/>
            </Link>
          </li>)}</ul>}
        </Panel>
      </div>

      {!readOnly && <GetStartedChecklist />}
      <CallSheet callId={callId} onClose={() => setCallId(null)}/>
    </div>
  );
}
