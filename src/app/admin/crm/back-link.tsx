import { ArrowLeft } from "lucide-react";

/** A way back to a list. A plain link: Next.js's client navigation can drop these clicks (see Profiles). */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} className="back">
      <ArrowLeft className="ic" aria-hidden />
      {children}
    </a>
  );
}
