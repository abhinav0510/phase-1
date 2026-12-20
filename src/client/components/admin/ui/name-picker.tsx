"use client";

import { Check, ChevronDown, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/shared/lib/utils";

export interface NameOption {
  /** What is saved: the name itself, or the record's id. */
  key: string;
  name: string;
  note?: string;
  /** Set when it can't be picked here: the reason, in a few words. */
  blocked?: string;
}

/**
 * Pick startups or investors from the full list, with a search box, instead of typing their names.
 * Anything already saved that matches no record shows in red, so it can be removed.
 */
export function NamePicker({
  label,
  noun,
  options,
  picked,
  onChange,
  single,
  disabled,
  action,
}: {
  label: string;
  noun: "startups" | "investors";
  options: NameOption[] | null;
  picked: string[];
  onChange: (_picked: string[]) => void;
  single?: boolean;
  disabled?: boolean;
  /** A button beside the search box (Save), where the open list can't cover it. */
  action?: React.ReactNode;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);

  const all = options ?? [];
  const words = q.trim().toLowerCase();
  const starts = (o: NameOption) => o.name.toLowerCase().startsWith(words);
  const found = words ? all.filter((o) => o.name.toLowerCase().includes(words)) : all;
  const shown = words ? [...found.filter(starts), ...found.filter((o) => !starts(o))] : found;
  const off = disabled || !options;

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector(".at")?.scrollIntoView({ block: "nearest" });
  }, [at, open]);

  const close = () => {
    setOpen(false);
    setQ("");
  };
  const remove = (key: string) => onChange(picked.filter((k) => k !== key));
  const toggle = (o: NameOption | undefined) => {
    if (!o || o.blocked) return;
    if (single) {
      onChange([o.key]);
      return close();
    }
    if (picked.includes(o.key)) remove(o.key);
    else onChange([...picked, o.key]);
    if (q) {
      setQ("");
      setAt(Math.max(0, all.indexOf(o)));
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      setAt((i) => Math.min(Math.max(i + (e.key === "ArrowDown" ? 1 : -1), 0), Math.max(shown.length - 1, 0)));
    } else if (e.key === "Enter") {
      e.preventDefault(); // never sends the form around it
      if (open) toggle(shown[at]);
    } else if (e.key === "Escape" && open) {
      e.stopPropagation();
      close();
    }
  };

  return (
    <div
      ref={box}
      className="np"
      data-name-picker
      onBlur={(e) => {
        if (!box.current?.contains(e.relatedTarget)) close();
      }}
    >
      {picked.length > 0 ? (
        <ul className="got" aria-label={`${label}: picked`}>
          {picked.map((key) => {
            const o = all.find((x) => x.key === key);
            const bad = !!options && !o;
            return (
              <li key={key} className={cn("one", bad && "bad")} title={bad ? `No ${noun.slice(0, -1)} has this name` : undefined}>
                <span>
                  {o?.name ?? key}
                  {bad ? " (not found)" : ""}
                </span>
                {!disabled ? (
                  <button type="button" aria-label={`Remove ${o?.name ?? key}`} onClick={() => remove(key)}>
                    <X className="ic" aria-hidden />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="line">
        <div className="in">
          <Search className="ic" aria-hidden />
          <input
            type="text"
            role="combobox"
            aria-label={label}
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={open && shown[at] ? `${id}-${at}` : undefined}
            autoComplete="off"
            spellCheck={false}
            disabled={off}
            value={q}
            placeholder={options ? `Search ${options.length} ${noun}…` : `The ${noun} couldn't be loaded. Reload the page.`}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
              setOpen(true);
            }}
            onKeyDown={onKeyDown}
          />
          <ChevronDown className="ic dn2" aria-hidden />
          {open && !off ? (
            // Pressing the mouse here must not take the focus out of the search box.
            <div className="list2" onMouseDown={(e) => e.preventDefault()}>
              {shown.length === 0 ? <p className="none">No {noun.slice(0, -1)} matches “{q.trim()}”.</p> : null}
              <div ref={list} id={`${id}-list`} role="listbox" aria-label={label} aria-multiselectable={!single || undefined}>
                {shown.map((o, i) => {
                  const on = picked.includes(o.key);
                  return (
                    <div
                      key={o.key}
                      id={`${id}-${i}`}
                      role="option"
                      aria-selected={on}
                      aria-disabled={o.blocked ? true : undefined}
                      className={i === at ? "at" : undefined}
                      onMouseMove={() => i !== at && setAt(i)}
                      onClick={() => toggle(o)}
                    >
                      <span>{o.name}</span>
                      {o.blocked || o.note ? <small>{o.blocked ?? o.note}</small> : null}
                      {on ? <Check className="ic" aria-hidden /> : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
        {action}
      </div>
    </div>
  );
}
