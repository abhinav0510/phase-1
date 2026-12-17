"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

/**
 * The panel that slides in from the right when a row is clicked (the walkthrough design). The page
 * renders it when the URL has ?open=…, so a panel can be linked to, and Back closes it. Escape or a
 * click outside closes it too. Opening and closing are full page loads (see the links on Profiles).
 */
export function CrmDrawer({
  closeHref,
  eyebrow,
  title,
  subtitle,
  badges,
  children,
}: {
  closeHref: string;
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  badges?: React.ReactNode;
  children: React.ReactNode;
}) {
  useEffect(() => {
    // A full load, like the links: Next.js's in-page navigation can hang in the admin area.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") window.location.assign(closeHref);
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [closeHref]);

  return (
    <div className="fixed inset-0 z-50" data-crm-drawer>
      <a href={closeHref} aria-label="Close" className="absolute inset-0 bg-navy-950/40" />
      <aside
        role="dialog"
        aria-modal="true"
        className="absolute right-0 top-0 flex h-full w-full max-w-xl flex-col border-l border-navy-100 bg-white shadow-2xl"
      >
        <header className="flex items-start gap-3 border-b border-navy-100 px-5 py-4">
          <div className="min-w-0 flex-1">
            {eyebrow ? <div className="text-xs text-navy-500">{eyebrow}</div> : null}
            <h2 className="mt-0.5 text-lg font-semibold text-navy-900">{title}</h2>
            {subtitle ? <div className="text-sm text-navy-500">{subtitle}</div> : null}
            {badges ? <div className="mt-2 flex flex-wrap gap-1.5">{badges}</div> : null}
          </div>
          <a href={closeHref} aria-label="Close panel" className="rounded-lg p-1 text-navy-400 hover:bg-navy-50 hover:text-navy-700">
            <X className="h-5 w-5" />
          </a>
        </header>
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-sm">{children}</div>
      </aside>
    </div>
  );
}
