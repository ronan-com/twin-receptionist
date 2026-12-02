import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { sessionQuery } from "@/lib/app/workspace";

// An owner the install made signed in with a one-time link and has no password yet. Say so once
// (a small pop-up) and point at Settings > Account; Settings keeps a banner up until a password is set.
const SEEN = "nudge.password";

export function PasswordNudge() {
  const navigate = useNavigate();
  const s = useQuery(sessionQuery()).data;
  const needs = Boolean(s?.signedIn && s.needsPassword && !s.launchPortalLinked && s.console);
  useEffect(() => {
    if (!needs) return;
    try {
      if (window.localStorage.getItem(SEEN)) return;
      window.localStorage.setItem(SEEN, "1");
    } catch {
      /* private window: it may show again, which is fine */
    }
    toast("Set up your next sign-in", {
      description: "In Settings → Account, connect your launch portal or set an agency password.",
      duration: 15_000,
      action: { label: "Open account", onClick: () => void navigate({ to: "/admin/settings", search: { tab: "account" } }) },
    });
  }, [needs, navigate]);
  return null;
}
