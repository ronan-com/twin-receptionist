import { describe, expect, test } from "bun:test";
import { adminNavFor, AGENCY_SECTIONS } from "./constants";
import { isNavActive } from "@/components/app/AppShell";

describe("beginner agency navigation", () => {
  test("owners get six destinations with no expanded agent submenus", () => {
    const nav = adminNavFor("agency");
    expect(nav.map((item) => item.label)).toEqual([
      "Home", "Customers", "Receptionists", "Calls & bookings", "Payments", "Help",
    ]);
    expect(nav.every((item) => !item.children?.length)).toBe(true);
  });

  test("existing deep links still select a destination", () => {
    const paths = [
      "/admin", "/admin/clients/example", "/admin/receptionists/new",
      "/admin/receptionists/voice", "/admin/receptionists/email", "/admin/voices",
      "/admin/calls", "/admin/billing", "/admin/phone-numbers",
      "/admin/connections", "/admin/integrations", "/admin/branding",
      "/admin/settings", "/admin/system", "/admin/usage", "/admin/audit",
    ];
    for (const path of paths) {
      expect(adminNavFor("agency").filter((item) => isNavActive(item, path))).toHaveLength(1);
    }
  });

  test("administrative and connection pages stay accessible in Help", () => {
    const destinations = AGENCY_SECTIONS.flatMap((section) => section.map((tab) => tab.to));
    expect(destinations).toContain("/admin/connections");
    expect(destinations).toContain("/admin/phone-numbers");
    expect(destinations).toContain("/admin/support-requests");
    expect(destinations).not.toContain("/admin/agencies");
    expect(destinations).not.toContain("/admin/test-lab");
  });

  test("platform staff retain their administrative navigation", () => {
    expect(adminNavFor("platform").some((item) => item.to === "/admin/settings")).toBe(true);
    expect(adminNavFor("platform").some((item) => item.children?.length)).toBe(true);
  });
});
