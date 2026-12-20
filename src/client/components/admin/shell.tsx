"use client";

import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { NavGroup } from "@/client/components/layout/nav";
import {
  AnnouncementCenter,
  type AnnouncementItem,
} from "@/client/components/announcements/announcement-center";
import { AdminSidebar, isNavActive } from "./sidebar";
import { TopSearch } from "./top-search";
import { UserMenu } from "./user-menu";

/**
 * Admin-only app frame (team access via /teamonly → /admin). Its look lives in src/app/admin/admin.css,
 * which only applies inside `.adm`.
 */
export function AdminShell({
  menu,
  counts,
  userName,
  userEmail,
  announcements,
  children,
}: {
  menu: NavGroup[];
  counts: Record<string, number>;
  userName: string | null;
  userEmail: string | null;
  announcements: { items: AnnouncementItem[]; unreadIds: number[] };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const current = menu
    .flatMap((g) => g.items)
    .filter((i) => isNavActive(pathname, i.href))
    .sort((a, b) => b.href.length - a.href.length)[0];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={open ? "adm open" : "adm"}>
      <AdminSidebar menu={menu} counts={counts} onNavigate={() => setOpen(false)} />
      {open ? <div className="scrim" onClick={() => setOpen(false)} /> : null}
      <div>
        <header id="top">
          <button
            type="button"
            className="ib menu"
            aria-label="Open the menu"
            aria-expanded={open}
            onClick={() => setOpen(true)}
          >
            <Menu className="ic" aria-hidden />
          </button>
          <div className="crumb">
            {current?.label ?? "Admin Panel"}
            <small>Admin Panel</small>
          </div>
          <TopSearch action="/admin/startups" />
          <AnnouncementCenter
            items={announcements.items}
            unreadIds={announcements.unreadIds}
            buttonClassName="h-10 w-10 rounded-[11px] border border-[#e3e9f2] bg-white"
          />
          <UserMenu
            userName={userName}
            userEmail={userEmail}
            settingsHref="/admin/settings"
            buttonClassName="rounded-[11px] border-[#e3e9f2]"
          />
        </header>
        <main>
          <div className="page" key={pathname}>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
