"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";

/**
 * The panel that slides in from the right. Escape, the X, or a click outside closes it. Give it
 * `closeHref` when the page opened it from the URL (a full page load), or `onClose` when it lives in
 * the browser only. `bare` leaves the body to the caller (a drawer with its own Tabs look="drawer").
 */
export function Drawer({
  closeHref,
  onClose,
  eyebrow,
  title,
  subtitle,
  badges,
  bare,
  children,
  ...rest
}: {
  closeHref?: string;
  onClose?: () => void;
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  badges?: React.ReactNode;
  bare?: boolean;
} & Omit<React.HTMLAttributes<HTMLDivElement>, "title">) {
  const close = useRef(() => {});
  close.current = () => {
    // A full load, like the links: Next.js's in-page navigation can hang in the admin area.
    if (onClose) onClose();
    else if (closeHref) window.location.assign(closeHref);
  };
  const x = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    x.current?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, []);

  const setX = (el: HTMLElement | null) => {
    x.current = el;
  };
  return (
    <div {...rest}>
      {closeHref && !onClose ? (
        <a href={closeHref} aria-label="Close" className="veil" tabIndex={-1} />
      ) : (
        <div className="veil" onClick={() => close.current()} />
      )}
      <aside className="dr" role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : "Details"}>
        <header>
          <div className="row">
            {eyebrow ? <small>{eyebrow}</small> : null}
            {closeHref && !onClose ? (
              <a ref={setX} href={closeHref} aria-label="Close panel" className="x">
                <X className="ic" aria-hidden />
              </a>
            ) : (
              <button ref={setX} type="button" aria-label="Close panel" className="x" onClick={() => close.current()}>
                <X className="ic" aria-hidden />
              </button>
            )}
          </div>
          <h2>{title}</h2>
          {subtitle ? <small>{subtitle}</small> : null}
          {badges ? <div className="row">{badges}</div> : null}
        </header>
        {bare ? children : <section>{children}</section>}
      </aside>
    </div>
  );
}
