"use client";

import { usePathname } from "next/navigation";
import { cn } from "@/shared/lib/utils";

/** The CRM tabs, each with the Pilot sheet tab(s) it shows (the agreed walkthrough design). */
export const CRM_TABS = [
  { href: "/admin/crm", label: "Overview", sheet: "The desk at a glance" },
  { href: "/admin/crm/deals", label: "Deals", sheet: "PIPELINE" },
  { href: "/admin/crm/startups", label: "Startups", sheet: "STARTUPS + STARTUP_PROFILE + Founders Info" },
  { href: "/admin/crm/investors", label: "Investors", sheet: "INVESTORS + INVESTOR_CRITERIA" },
  { href: "/admin/crm/followups", label: "Follow-ups", sheet: "FOLLOWUP_DIARY + next actions" },
  { href: "/admin/crm/deal-ops", label: "Deal Ops", sheet: "DEAL_OPS" },
  { href: "/admin/crm/settings", label: "Settings", sheet: "CONFIG + TEMPLATES" },
] as const;

export function CrmTabs() {
  const pathname = usePathname() ?? "";
  const active = (href: string) => (href === "/admin/crm" ? pathname === href : pathname === href || pathname.startsWith(href + "/"));
  return (
    <nav aria-label="CRM tabs" className="-mb-px flex gap-1 overflow-x-auto" data-crm-tabs>
      {CRM_TABS.map((t) => (
        <a
          key={t.href}
          href={t.href}
          title={`Sheet: ${t.sheet}`}
          aria-current={active(t.href) ? "page" : undefined}
          className={cn(
            "whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium",
            active(t.href) ? "border-navy-900 text-navy-900" : "border-transparent text-navy-500 hover:text-navy-800",
          )}
        >
          {t.label}
        </a>
      ))}
    </nav>
  );
}
