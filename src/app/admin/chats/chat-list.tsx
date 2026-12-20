"use client";

import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/client/components/ui/badge";

export interface ChatListItem {
  id: number;
  startup: string;
  investor: string;
  messages: number;
  last: string;
  when: string;
}

/** The chats beside the open transcript. Picking one loads the page with `?thread=<id>`. */
export function ChatList({ items, openId }: { items: ChatListItem[]; openId: number | null }) {
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const needle = q.trim().toLowerCase();
  const shown = needle ? items.filter((t) => `${t.startup} ${t.investor}`.toLowerCase().includes(needle)) : items;

  // Opening a chat reloads the page; bring the open one back into view inside the list.
  useEffect(() => {
    const el = box.current;
    const on = el?.querySelector("a[aria-current]");
    if (!el || !on) return;
    const below = on.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom;
    if (below > 0) el.scrollTop += below + 12;
  }, []);

  return (
    <div ref={box} className="card list min-[941px]:sticky min-[941px]:top-20">
      <div className="filters !mb-0 px-1.5 pb-2.5 pt-1.5">
        <span className="q !max-w-none">
          <Search className="ic" aria-hidden />
          <input
            type="search"
            placeholder="Search startup or investor"
            aria-label="Search startup or investor"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </span>
      </div>
      {shown.map((t) => (
        <a key={t.id} href={`/admin/chats?thread=${t.id}`} aria-current={t.id === openId ? "true" : undefined}>
          <span className="row sp !flex-nowrap">
            <b>{t.startup}</b>
            <Badge>
              {t.messages} message{t.messages === 1 ? "" : "s"}
            </Badge>
          </span>
          <span className="block">{t.investor}</span>
          <span className="sub block truncate">{t.last}</span>
          <span className="sub block">{t.when}</span>
        </a>
      ))}
      {shown.length ? null : <p className="empty">No chats match</p>}
    </div>
  );
}
