import { AlertTriangle, ArrowLeft, Check, Info } from "lucide-react";
import { cn } from "@/shared/lib/utils";

/** The building blocks of an admin page (server-safe). Their look is in src/app/admin/admin.css. */

/** The title row of a page: name, one line about it, actions on the right, and a way back. */
export function PageHead({
  title,
  sub,
  actions,
  back,
  badges,
}: {
  title: React.ReactNode;
  sub?: React.ReactNode;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
  badges?: React.ReactNode;
}) {
  return (
    <>
      {back ? (
        <a className="back" href={back.href}>
          <ArrowLeft className="ic" aria-hidden />
          {back.label}
        </a>
      ) : null}
      <div className="ph">
        <div>
          <h1>{title}</h1>
          {badges ? <div className="row" style={{ marginTop: 6 }}>{badges}</div> : null}
          {sub ? <p>{sub}</p> : null}
        </div>
        {actions ? <div className="acts">{actions}</div> : null}
      </div>
    </>
  );
}

/** A card: title, a line under it, something on the right, then the content. */
export function Panel({
  title,
  sub,
  right,
  className,
  children,
  ...rest
}: {
  title?: React.ReactNode;
  sub?: React.ReactNode;
  right?: React.ReactNode;
} & Omit<React.HTMLAttributes<HTMLElement>, "title">) {
  return (
    <section className={cn("card", className)} {...rest}>
      {title || right ? (
        <header>
          <div>
            {title ? <h2>{title}</h2> : null}
            {sub ? <p>{sub}</p> : null}
          </div>
          {right}
        </header>
      ) : null}
      {children}
    </section>
  );
}

/** A number with a name. Give it `href` to make the whole tile a link. */
export function StatTile({
  label,
  value,
  detail,
  icon,
  href,
  on,
  extra,
  mini,
  ...rest
}: {
  label: string;
  value: React.ReactNode;
  detail?: React.ReactNode;
  icon?: React.ReactNode;
  href?: string;
  on?: boolean;
  /** Beside the number (a ring, a small line). */
  extra?: React.ReactNode;
  /** Under the number, full width (a small line or strip). */
  mini?: React.ReactNode;
} & React.HTMLAttributes<HTMLElement>) {
  const body = (
    <>
      <span className="l">
        {icon}
        {label}
      </span>
      <span className="v">
        {typeof value === "number" ? value.toLocaleString("en-IN") : value}
        {extra}
      </span>
      {mini ? <span className="mini">{mini}</span> : null}
      <span className="d" style={mini ? { margin: 0 } : undefined}>
        {detail}
      </span>
    </>
  );
  const cls = cn("tile", on && "on", rest.className);
  return href ? (
    <a {...rest} href={href} className={cls}>
      {body}
    </a>
  ) : (
    <div {...rest} className={cls}>
      {body}
    </div>
  );
}

const NOTE_ICON = { info: Info, warn: AlertTriangle, bad: AlertTriangle, ok: Check };

/** A message in a coloured box. */
export function Note({ tone = "info", children, className, ...rest }: { tone?: "info" | "warn" | "bad" | "ok" } & React.HTMLAttributes<HTMLDivElement>) {
  const Icon = NOTE_ICON[tone];
  return (
    <div className={cn("note", tone !== "info" && tone, className)} {...rest}>
      <Icon className="ic" aria-hidden />
      <div>{children}</div>
    </div>
  );
}

export function Empty({ title, message }: { title: string; message?: React.ReactNode }) {
  return (
    <div className="empty">
      <b>{title}</b>
      {message}
    </div>
  );
}

/** A grid of facts. An empty value shows as a dash. */
export function Kv({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="kv">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v === null || v === undefined || v === "" ? "—" : v}</dd>
        </div>
      ))}
    </dl>
  );
}
