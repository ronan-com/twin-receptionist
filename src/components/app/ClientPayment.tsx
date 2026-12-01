import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/base";
import { Button } from "@/components/ui/button";
import { Panel, ErrorState } from "@/components/app/primitives";
import type { CustomerPlan } from "./CustomerBilling";

export function ClientPayment({ businessId }: { businessId: string }) {
  const q = useQuery({
    queryKey: ["customer-payment", businessId],
    queryFn: () => api.get<{billing: CustomerPlan | null}>("/api/manage/" + encodeURIComponent(businessId) + "/customer-billing"),
  });
  if (q.isError) {
    return <Panel title="Your subscription"><ErrorState message={q.error.message} onRetry={() => void q.refetch()} /></Panel>;
  }
  if (q.isPending) return <Panel title="Your subscription"><p>Loading billing details…</p></Panel>;
  const b = q.data.billing;
  if (!b) return null;
  const message = {
    active: "Your agency has marked your subscription active.",
    past_due: b.portalUrl ? "Open your billing portal to review your payment." : "Please contact your agency about your payment.",
    cancelled: "Your agency has marked this subscription cancelled.",
    not_started: b.portalUrl
      ? "Use Stripe to start your subscription. If you have already paid, open your billing portal."
      : "Use Stripe to start your subscription. If you have already paid, contact your agency before subscribing again.",
  };
  return (
    <Panel title="Your subscription">
      <p className="text-sm">{b.currency} {(b.monthlyCents / 100).toFixed(2)} per month</p>
      <p className="mt-2 text-sm text-ink-muted">{message[b.status]}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {b.status === "not_started" && <Button asChild><a href={b.checkoutUrl} target="_blank" rel="noopener noreferrer">Subscribe with Stripe</a></Button>}
        {b.portalUrl && <Button variant="outline" asChild><a href={b.portalUrl} target="_blank" rel="noopener noreferrer">Manage billing in Stripe</a></Button>}
      </div>
    </Panel>
  );
}
