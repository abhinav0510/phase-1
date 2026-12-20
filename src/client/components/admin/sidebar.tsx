"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Building2,
  CalendarClock,
  ClipboardList,
  FileBarChart,
  FileText,
  HandCoins,
  Handshake,
  KanbanSquare,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Mail,
  Megaphone,
  MessageSquare,
  Send,
  Settings,
  Target,
  UserCircle,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { NavGroup, NavIcon } from "@/client/components/layout/nav";
import { SignOutButton } from "@/client/components/layout/signout-button";

const ICONS: Record<NavIcon, LucideIcon> = {
  crm: KanbanSquare,
  dashboard: LayoutDashboard,
  startup: Building2,
  financials: Wallet,
  round: Target,
  shares: Send,
  investors: Users,
  funding: HandCoins,
  meetings: CalendarClock,
  documents: FileText,
  users: ClipboardList,
  reports: BarChart3,
  settings: Settings,
  profile: UserCircle,
  matches: Handshake,
  weekly: FileBarChart,
  mail: Mail,
  announce: Megaphone,
  chat: MessageSquare,
  activity: Activity,
  access: KeyRound,
};

export function isNavActive(pathname: string, href: string) {
  if (pathname === href) return true;
  if (href === "/admin") return false;
  return pathname.startsWith(href + "/");
}

/** The grouped menu on the left. On a phone it slides in over the page. */
export function AdminSidebar({
  menu,
  counts,
  onNavigate,
}: {
  menu: NavGroup[];
  /** Work waiting, by menu link. */
  counts: Record<string, number>;
  onNavigate: () => void;
}) {
  const pathname = usePathname();
  const [navigatingTo, setNavigatingTo] = useState<string | null>(null);

  useEffect(() => {
    setNavigatingTo(null);
  }, [pathname]);

  return (
    <aside id="side">
      <div className="brand">
        <span>
          <Image src="/images/logo-icon.png" alt="" width={26} height={26} priority />
        </span>
        <div>
          <b>Sidana Ventures</b>
          <small>Admin Panel</small>
        </div>
      </div>
      <nav aria-label="Admin menu">
        {menu.map((group) => (
          <div key={group.label}>
            <h2>{group.label}</h2>
            {group.items.map((item) => {
              const active = isNavActive(pathname, item.href);
              const Icon = navigatingTo === item.href ? Loader2 : ICONS[item.icon];
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    if (pathname !== item.href) setNavigatingTo(item.href);
                    onNavigate();
                  }}
                  className={active ? "ni on" : "ni"}
                >
                  <Icon className={navigatingTo === item.href ? "ic spin" : "ic"} aria-hidden />
                  {item.label}
                  {counts[item.href] ? <b>{counts[item.href].toLocaleString("en-IN")}</b> : null}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="signout">
        <SignOutButton variant="nav" />
      </div>
    </aside>
  );
}
