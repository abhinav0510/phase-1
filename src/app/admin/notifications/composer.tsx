"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, FlaskConical, Plus, Search, Send, X } from "lucide-react";
import { Note, Panel } from "@/client/components/admin/ui/kit";
import {
  cleanSubject,
  parseEmailList,
  renderBroadcast,
} from "@/shared/lib/email-render";
import { sendBroadcast, sendTestEmail, type ComposeInput } from "./actions";

export interface ComposerStartup {
  id: number;
  name: string;
  emails: string[];
  founderName: string | null;
}

interface Planned {
  key: string;
  label: string;
  mergeStartupName: string | null;
  founderName: string | null;
  to: string[];
}

const SENDER = "Sidana Ventures <investors@sidanaventures.com>";

export function BroadcastComposer({
  startups,
  adminEmail,
}: {
  startups: ComposerStartup[];
  adminEmail: string | null;
}) {
  const router = useRouter();
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<"all" | "selected">("all");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [query, setQuery] = useState("");
  const [extra, setExtra] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("Hi {{founder_name}},\n\n");
  const [previewIdx, setPreviewIdx] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const reachableCount = startups.filter((s) => s.emails.length).length;
  const parsedExtra = useMemo(() => parseEmailList(extra), [extra]);

  // Mirrors the server's planRecipients(); the server recomputes it on send.
  const planned = useMemo(() => {
    const chosen = mode === "all" ? startups : startups.filter((s) => selected.has(s.id));
    const list: Planned[] = [];
    const covered = new Set<string>();
    let skipped = 0;
    for (const s of chosen) {
      if (!s.emails.length) {
        skipped++;
        continue;
      }
      list.push({
        key: `s${s.id}`,
        label: s.name,
        mergeStartupName: s.name,
        founderName: s.founderName,
        to: s.emails,
      });
      s.emails.forEach((e) => covered.add(e));
    }
    for (const e of parsedExtra.valid) {
      if (covered.has(e)) continue;
      covered.add(e);
      list.push({ key: `e${e}`, label: e, mergeStartupName: null, founderName: null, to: [e] });
    }
    return { list, skipped };
  }, [mode, startups, selected, parsedExtra.valid]);

  const addressCount = planned.list.reduce((n, p) => n + p.to.length, 0);
  const current = planned.list[Math.min(previewIdx, Math.max(planned.list.length - 1, 0))];
  const rendered = renderBroadcast({
    subject: subject || "(no subject)",
    body,
    startupName: current?.mergeStartupName ?? null,
    founderName: current?.founderName ?? null,
  });

  const q = query.trim().toLowerCase();
  const visible = q ? startups.filter((s) => s.name.toLowerCase().includes(q)) : startups;

  const contentReady =
    !!cleanSubject(subject) && !!body.trim() && parsedExtra.invalid.length === 0;
  const canSend = contentReady && planned.list.length > 0 && !pending;

  const input = (): ComposeInput => ({
    mode,
    startupIds: Array.from(selected),
    extraEmails: extra,
    subject,
    body,
  });

  function toggle(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectVisible() {
    setSelected((prev) => {
      const next = new Set(prev);
      visible.filter((s) => s.emails.length).forEach((s) => next.add(s.id));
      return next;
    });
  }

  function insertField(field: string) {
    const el = bodyRef.current;
    if (!el) {
      setBody((b) => b + field);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = body.slice(0, start) + field + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + field.length, start + field.length);
    });
  }

  function onTest() {
    setNotice(null);
    startTransition(async () => {
      const r = await sendTestEmail(input());
      if (r.ok) {
        setNotice({ ok: true, text: `Test copy sent to ${adminEmail}. It should arrive within a minute.` });
        router.refresh();
      } else {
        setNotice({ ok: false, text: r.error });
      }
    });
  }

  function onConfirmSend() {
    setNotice(null);
    startTransition(async () => {
      const r = await sendBroadcast({ ...input(), confirmCount: planned.list.length });
      setConfirmOpen(false);
      setTyped("");
      if (r.ok) {
        router.push(`/admin/notifications/${r.broadcastId}`);
      } else {
        setNotice({ ok: false, text: r.error });
      }
    });
  }

  const pl = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

  return (
    <>
      <div className="g">
        <Panel className="c7" title="Write the email" sub={`Sent from ${SENDER} · one email per startup to every address on file`}>
          <fieldset>
            <legend className="h3 !mt-0">Recipients</legend>
            <div className="row !gap-x-5">
              <label className="row cursor-pointer">
                <input type="radio" name="mode" checked={mode === "all"} onChange={() => setMode("all")} />
                All platform startups <span className="sub">({reachableCount} with an email on file)</span>
              </label>
              <label className="row cursor-pointer">
                <input type="radio" name="mode" checked={mode === "selected"} onChange={() => setMode("selected")} />
                Choose startups
                {mode === "selected" ? <span className="sub">({selected.size} selected)</span> : null}
              </label>
            </div>

            {mode === "selected" ? (
              <div className="mt-3">
                <div className="filters !mb-2">
                  <span className="q">
                    <Search className="ic" aria-hidden />
                    <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search startups…" />
                  </span>
                  <button type="button" className="btn s" onClick={selectVisible}>
                    Select shown
                  </button>
                  <button type="button" className="btn s" onClick={() => setSelected(new Set())}>
                    Clear
                  </button>
                </div>
                <div className="pick">
                  {visible.map((s) => {
                    const has = s.emails.length > 0;
                    return (
                      <label key={s.id} className={has ? "cursor-pointer" : "cursor-not-allowed opacity-60"}>
                        <input type="checkbox" disabled={!has} checked={selected.has(s.id)} onChange={() => toggle(s.id)} />
                        {s.name}
                        <small>{has ? `${s.emails.length} ${pl(s.emails.length, "email")}` : "no email on file"}</small>
                      </label>
                    );
                  })}
                  {!visible.length ? <p className="empty">No startups match.</p> : null}
                </div>
              </div>
            ) : null}
          </fieldset>

          <div className="form mt-4">
            <label className="f w">
              Also send to (optional, comma-separated)
              <textarea
                value={extra}
                onChange={(e) => setExtra(e.target.value)}
                rows={2}
                placeholder="founder@startup.com, another@company.com"
                className="!min-h-[62px]"
              />
              {parsedExtra.invalid.length ? <small className="!text-[#96253f]">Not valid: {parsedExtra.invalid.join(", ")}</small> : null}
            </label>
            <label className="f w">
              Subject
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value.slice(0, 200))}
                placeholder="e.g. Platform update: your new founder dashboard"
              />
            </label>
            <label className="f w">
              Message
              <textarea ref={bodyRef} value={body} onChange={(e) => setBody(e.target.value.slice(0, 20000))} rows={10} />
              <small>
                Plain text. Blank lines start a new paragraph; links become clickable. The Sidana signature is added
                automatically.
              </small>
            </label>
          </div>
          <div className="row mb-4 mt-2">
            {["{{founder_name}}", "{{startup_name}}"].map((f) => (
              <button key={f} type="button" className="btn s" onClick={() => insertField(f)}>
                <Plus className="ic" aria-hidden />
                {f}
              </button>
            ))}
          </div>

          <Note>
            <strong>{planned.list.length}</strong> {pl(planned.list.length, "email")} to <strong>{addressCount}</strong>{" "}
            {pl(addressCount, "address", "addresses")}
            {planned.skipped ? ` · ${planned.skipped} ${pl(planned.skipped, "startup")} skipped (no email on file)` : null}
          </Note>
          {notice ? (
            <Note tone={notice.ok ? "ok" : "bad"} role="status">
              {notice.text}
            </Note>
          ) : null}

          <div className="row mt-3">
            <button type="button" className="btn" onClick={onTest} disabled={!contentReady || pending || !adminEmail}>
              <FlaskConical className="ic" aria-hidden />
              Send test to me
            </button>
            <button
              type="button"
              className="btn p"
              onClick={() => {
                setTyped("");
                setConfirmOpen(true);
              }}
              disabled={!canSend}
            >
              <Send className="ic" aria-hidden />
              Send to {planned.list.length} {pl(planned.list.length, "recipient")}…
            </button>
          </div>
          {adminEmail ? (
            <p className="sub mt-2">The test goes only to {adminEmail}, personalised as the first recipient.</p>
          ) : null}
        </Panel>

        <Panel
          className="c5 max-[1180px]:!col-span-12 min-[1181px]:sticky min-[1181px]:top-[120px]"
          title="Preview"
          sub="As the recipient sees it"
          right={
            planned.list.length > 1 ? (
              <select
                aria-label="Preview as"
                value={Math.min(previewIdx, planned.list.length - 1)}
                onChange={(e) => setPreviewIdx(Number(e.target.value))}
                className="w-[210px]"
              >
                {planned.list.slice(0, 300).map((p, i) => (
                  <option key={p.key} value={i}>
                    {p.label}
                  </option>
                ))}
              </select>
            ) : null
          }
        >
          <div className="letter !p-0">
            <header>
              <p className="[overflow-wrap:anywhere]">From: {SENDER}</p>
              <p className="[overflow-wrap:anywhere]">To: {current ? current.to.join(", ") : "—"}</p>
              <p className="[overflow-wrap:anywhere]">
                Subject: <b>{rendered.subject}</b>
              </p>
            </header>
            <iframe title="Email preview" sandbox="" srcDoc={rendered.html} className="block h-[460px] w-full bg-white" />
          </div>
        </Panel>
      </div>

      {confirmOpen ? (
        <>
          <div
            className="md"
            role="dialog"
            aria-modal="true"
            aria-labelledby="send-title"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !pending) setConfirmOpen(false);
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id="send-title" className="flex items-center gap-2">
                <AlertTriangle className="ic text-amber-500" aria-hidden />
                Send this email?
              </h2>
              <button type="button" className="tb" onClick={() => setConfirmOpen(false)} aria-label="Close">
                <X className="ic" aria-hidden />
              </button>
            </div>
            <p>
              <strong>{planned.list.length}</strong> {pl(planned.list.length, "email")} will go to{" "}
              <strong>{addressCount}</strong> {pl(addressCount, "address", "addresses")} from {SENDER}. Sent emails
              can&apos;t be recalled.
            </p>
            <p className="my-3 [overflow-wrap:anywhere]">
              <span className="sub">Subject:</span> {cleanSubject(subject)}
            </p>
            <label className="f">
              Type <strong>{planned.list.length}</strong> to confirm
              <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="numeric" autoComplete="off" />
            </label>
            <div className="row">
              <button type="button" className="btn" onClick={() => setConfirmOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn p"
                onClick={onConfirmSend}
                disabled={typed.trim() !== String(planned.list.length) || pending}
              >
                <Send className="ic" aria-hidden />
                {pending ? "Sending…" : "Send now"}
              </button>
            </div>
          </div>
          <div className="veil m" />
        </>
      ) : null}
    </>
  );
}
