"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

/** One picked value of a list's filter, kept in the URL like the tabs, so a link can open the list filtered. */
export function useUrlFilter<T extends string>(name: string, allowed: readonly T[]): [T | null, (_v: T | null) => void] {
  const fromUrl = useSearchParams().get(name) as T | null;
  const [value, setValue] = useState<T | null>(fromUrl && allowed.includes(fromUrl) ? fromUrl : null);
  return [
    value,
    (v) => {
      setValue(v);
      const url = new URL(window.location.href);
      if (v) url.searchParams.set(name, v);
      else url.searchParams.delete(name);
      window.history.replaceState(window.history.state, "", url);
    },
  ];
}
