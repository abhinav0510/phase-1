"use client";

import { Search } from "lucide-react";
import { useRef } from "react";

/** Startup search in the top bar, always open. Submits to the Startups list as `?q=`. */
export function TopSearch({ action }: { action: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <form action={action} className="gs" role="search">
      <button
        type="submit"
        aria-label="Search"
        onClick={(e) => {
          if (!input.current?.value.trim()) {
            e.preventDefault();
            input.current?.focus();
          }
        }}
      >
        <Search className="ic" aria-hidden />
      </button>
      <input ref={input} name="q" type="search" placeholder="Search startups…" aria-label="Search startups" />
    </form>
  );
}
