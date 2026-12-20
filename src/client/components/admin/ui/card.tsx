import { cn } from "@/shared/lib/utils";

/** A card whose header and body are separate parts. New pages use Panel (./kit). */
export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <section className={cn("card flush", className)}>{children}</section>;
}

export function CardHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <header>
      <div>
        <h2>{title}</h2>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {action}
    </header>
  );
}

export function CardBody({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("body", className)}>{children}</div>;
}
