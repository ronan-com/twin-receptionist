import { sql } from "./db";
import { ValidationError } from "./prompt";

export type CustomerBilling = {
  monthlyCents: number;
  currency: string;
  checkoutUrl: string;
  portalUrl?: string;
  status: "not_started" | "active" | "past_due" | "cancelled";
};
const currencies = ["AUD", "USD", "NZD", "GBP", "EUR", "CAD"];
const statuses = ["not_started", "active", "past_due", "cancelled"];

function cleanPortalUrl(value: unknown): string {
  if (value === "") return "";
  if (typeof value === "string" && value.length <= 1000) {
    const trimmed = value.trim();
    if (/^https:\/\/billing\.stripe\.com\/p\/login\/[A-Za-z0-9_]+\/?$/.test(trimmed)) return trimmed;
  }
  throw new ValidationError("Use the shareable customer portal login link from your Stripe dashboard.");
}

export function cleanCustomerBilling(input: any): CustomerBilling {
  const monthlyCents = input?.monthlyCents;
  if (!Number.isSafeInteger(monthlyCents) || monthlyCents < 1 || monthlyCents > 100_000_000) throw new ValidationError("Enter a valid monthly price.");
  if (!currencies.includes(input?.currency)) throw new ValidationError("Choose a supported currency.");
  if (!statuses.includes(input?.status)) throw new ValidationError("Choose a payment status.");
  let u: URL;
  try { u = new URL(String(input?.checkoutUrl || "")); } catch { throw new ValidationError("Paste your Stripe Payment Link."); }
  if (u.protocol !== "https:" || u.hostname !== "buy.stripe.com" || u.port || u.username || u.password || !/^\/[A-Za-z0-9_]+$/.test(u.pathname) || u.toString().length > 1000) throw new ValidationError("Use a Stripe Payment Link from buy.stripe.com.");
  const plan: CustomerBilling = { monthlyCents, currency: input.currency, checkoutUrl: u.toString(), status: input.status };
  if (input.portalUrl !== undefined) plan.portalUrl = cleanPortalUrl(input.portalUrl);
  return plan;
}

function toPlan(row: any): CustomerBilling {
  return {
    monthlyCents: Number(row.monthly_cents),
    currency: row.currency,
    checkoutUrl: row.checkout_url,
    status: row.status,
    ...(row.portal_url ? {portalUrl: row.portal_url} : {}),
  };
}

export async function readCustomerBilling(orgId: string, companyId: string): Promise<CustomerBilling | null> {
  const [row] = await sql`select monthly_cents, currency, checkout_url, portal_url, status from customer_billing where org_id = ${orgId} and company_id = ${companyId}`;
  return row ? toPlan(row) : null;
}

export async function writeCustomerBilling(orgId: string, companyId: string, input: any): Promise<CustomerBilling> {
  const b = cleanCustomerBilling(input);
  // Older dashboards omit portalUrl when saving the price. An explicit empty value removes the link.
  const [row] = await sql`insert into customer_billing (org_id, company_id, monthly_cents, currency, checkout_url, portal_url, status)
    select org_id, id, ${b.monthlyCents}, ${b.currency}, ${b.checkoutUrl}, ${b.portalUrl || null}, ${b.status}
    from companies where id = ${companyId} and org_id = ${orgId}
    on conflict (company_id) do update set monthly_cents = excluded.monthly_cents, currency = excluded.currency,
      checkout_url = excluded.checkout_url, status = excluded.status, updated_at = now(),
      portal_url = case when ${b.portalUrl !== undefined} then excluded.portal_url else customer_billing.portal_url end
    where customer_billing.org_id = excluded.org_id
    returning monthly_cents, currency, checkout_url, portal_url, status`;
  if (!row) throw new ValidationError("Client is not in your agency.");
  return toPlan(row);
}
