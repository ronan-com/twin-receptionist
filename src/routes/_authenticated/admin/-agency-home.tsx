import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Bot, Building2, CalendarCheck, ChevronRight, LifeBuoy, PhoneCall, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, InitialsAvatar, Panel } from "@/components/app/primitives";
import { GetStartedChecklist } from "@/components/onboarding/Checklist";
import { companyApi, getAdminAppointmentsLeads, getConsoleCalls } from "@/lib/api/console";
import { rangeKey } from "@/lib/app/queries";
import { resolveRange } from "@/lib/app/date-range";
import { fmtNumber } from "@/lib/app/format";
import { isInRange } from "@/lib/app/metrics";
import { useConsole } from "./-shared";

export function AgencyHome() {
  const { ws, orgName, readOnly } = useConsole();
  const range = resolveRange("today", ws.range.timezone);
  const customers = useQuery({ queryKey: ["console", "companies"], queryFn: companyApi.list });
  const calls = useQuery({ queryKey: ["console", "calls", rangeKey(range)], queryFn: () => getConsoleCalls(range), refetchInterval: 30_000 });
  const bookings = useQuery({ queryKey: ["console", "bookings-leads", rangeKey(range)], queryFn: () => getAdminAppointmentsLeads(range) });
  const rows = (customers.data ?? []).filter((customer) => !customer.is_demo);
  const callCount = calls.data?.filter((call) => isInRange(call.started_at, range.from, range.to) && (call.channel === "call" || call.channel === "web")).length;
  const bookingCount = bookings.data?.appointments.filter((booking) => booking.status !== "cancelled").length;

  return (
    <div className="agency-home" data-page="agency-home">
      <header className="agency-welcome">
        <p className="agency-eyebrow">{orgName || "Your business"}</p>
        <h1>Your business, at a glance.</h1>
        <p>Add a customer, look after their receptionist and see what happens on their calls.</p>
        {!readOnly && <Button asChild className="agency-primary"><Link to="/admin/clients" search={{ add: "1" } as never}><Plus className="mr-2 h-4 w-4" /> Add a customer</Link></Button>}
      </header>

      <nav className="agency-actions" aria-label="Business actions">
        <Link to="/admin/receptionists"><Bot /><span><strong>Manage receptionists</strong><small>Set up, change or test a receptionist</small></span><ChevronRight /></Link>
        <Link to="/admin/calls"><PhoneCall /><span><strong>Calls & bookings</strong><small>See calls, messages and appointments</small></span><ChevronRight /></Link>
        <Link to="/admin/tutorials"><LifeBuoy /><span><strong>Show me how</strong><small>Short guides and help when you need it</small></span><ChevronRight /></Link>
      </nav>

      {!readOnly && <GetStartedChecklist />}

      <div className="agency-today">
        <Link to="/admin/calls"><PhoneCall aria-hidden /><span><strong>{calls.isPending ? "…" : calls.isError ? "Unavailable" : fmtNumber(callCount)}</strong><small>Calls today</small></span></Link>
        <Link to="/admin/calls" search={{ view: "bookings" }}><CalendarCheck aria-hidden /><span><strong>{bookings.isPending ? "…" : bookings.isError ? "Unavailable" : fmtNumber(bookingCount)}</strong><small>Bookings today</small></span></Link>
      </div>
      {calls.isError || bookings.isError ? <ErrorState message="Today's activity couldn't load." onRetry={() => { void calls.refetch(); void bookings.refetch(); }} /> : null}

      <Panel title="Your customers" padded={false} actions={<Button asChild variant="ghost" size="sm"><Link to="/admin/clients">View all</Link></Button>}>
        {customers.isPending ? <p className="p-6 text-sm text-ink-muted">Loading your customers…</p> : customers.isError ? (
          <div className="p-4"><ErrorState message="Your customers couldn't load." onRetry={() => void customers.refetch()} /></div>
        ) : rows.length === 0 ? (
          <EmptyState icon={Building2} title="Ready for your first customer" description="Add their business details, then we'll guide you through setting up their receptionist." action={!readOnly ? <Button asChild><Link to="/admin/clients" search={{ add: "1" } as never}>Add a customer</Link></Button> : undefined} />
        ) : (
          <ul className="divide-y divide-hairline">
            {rows.slice(0, 6).map((customer) => <li key={customer.id}>
              <Link to="/admin/clients/$businessId" params={{ businessId: customer.id }} className="agency-customer row-hover">
                <InitialsAvatar name={customer.name} size={36} />
                <span><strong>{customer.name}</strong><small>{customer.onboarding_pending ? "Waiting for setup" : customer.receptionists.length ? `${customer.receptionists.length} receptionist${customer.receptionists.length === 1 ? "" : "s"}` : "Ready to set up a receptionist"}</small></span>
                <ChevronRight className="ml-auto h-4 w-4 text-ink-muted" />
              </Link>
            </li>)}
          </ul>
        )}
      </Panel>
    </div>
  );
}
