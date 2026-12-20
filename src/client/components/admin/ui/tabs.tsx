"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/shared/lib/utils";

export interface TabItem {
  key: string;
  label: string;
  count?: number;
  content: React.ReactNode;
}

/**
 * Tabs instead of one long page. Every panel is on the page from the start (a server page passes its
 * content in), the closed ones are only hidden, so switching is instant and nothing is loaded twice.
 * The open tab is kept in the URL as `?<name>=<key>`, so a tab can be linked to and survives a reload.
 *
 * `look`: "page" sticks under the top bar, "inner" sits inside a card, "chips" draws filter-like pills,
 * "drawer" is for a side panel (the panels scroll under the tabs).
 */
export function Tabs({
  name = "tab",
  items,
  look = "page",
  className,
  label,
  initial,
}: {
  name?: string;
  items: (TabItem | null | false | undefined)[];
  look?: "page" | "inner" | "chips" | "drawer";
  className?: string;
  label?: string;
  /** The tab open at first (left out: the first one). */
  initial?: string;
}) {
  const tabs = items.filter(Boolean) as TabItem[];
  const fromUrl = useSearchParams().get(name);
  const [picked, setPicked] = useState<string | null>(null);
  const id = useId();
  const wanted = picked ?? fromUrl;
  const start = tabs.find((t) => t.key === initial)?.key ?? tabs[0]?.key;
  const current = tabs.some((t) => t.key === wanted) ? wanted : start;
  const list = useRef<HTMLDivElement>(null);

  // On a narrow screen the row of tabs scrolls sideways: keep the open one in view.
  useEffect(() => {
    const row = list.current;
    const on = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!row || !on || row.scrollWidth <= row.clientWidth) return;
    const a = row.getBoundingClientRect();
    const b = on.getBoundingClientRect();
    if (b.left < a.left) row.scrollLeft -= a.left - b.left + 16;
    else if (b.right > a.right) row.scrollLeft += b.right - a.right + 16;
  }, [current]);

  function pick(key: string) {
    setPicked(key);
    const url = new URL(window.location.href);
    if (key === start) url.searchParams.delete(name);
    else url.searchParams.set(name, key);
    window.history.replaceState(window.history.state, "", url);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const step = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[e.key];
    if (!step) return;
    e.preventDefault();
    const i = tabs.findIndex((t) => t.key === current);
    const next = tabs[(i + step + tabs.length) % tabs.length];
    pick(next.key);
    document.getElementById(`${id}-${next.key}`)?.focus();
  }

  const chips = look === "chips";
  const panels = tabs.map((t) => (
    <div key={t.key} role="tabpanel" id={`${id}-p-${t.key}`} aria-labelledby={`${id}-${t.key}`} hidden={t.key !== current}>
      {t.content}
    </div>
  ));
  return (
    <>
      <div ref={list} role="tablist" aria-label={label} onKeyDown={onKeyDown} className={cn(chips ? "chips tabchips" : "tabs", look === "inner" && "in", className)}>
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`${id}-${t.key}`}
            aria-controls={`${id}-p-${t.key}`}
            aria-selected={t.key === current}
            tabIndex={t.key === current ? 0 : -1}
            className={chips ? cn("chip", t.key === current && "on") : undefined}
            onClick={() => pick(t.key)}
          >
            {t.label}
            {t.count !== undefined ? chips ? <b>{t.count.toLocaleString("en-IN")}</b> : <em>{t.count.toLocaleString("en-IN")}</em> : null}
          </button>
        ))}
      </div>
      {look === "drawer" ? <section>{panels}</section> : panels}
    </>
  );
}
