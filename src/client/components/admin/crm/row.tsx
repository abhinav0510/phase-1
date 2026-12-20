"use client";

/** A table row that opens a page when clicked anywhere but on a link or button inside it. */
export function LinkRow({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <tr
      className="lk"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a,button,input,select,label")) return;
        // A full load, like the links: Next.js client navigation can drop clicks in the CRM.
        window.location.assign(href);
      }}
    >
      {children}
    </tr>
  );
}
