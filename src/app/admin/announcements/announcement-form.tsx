"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Megaphone } from "lucide-react";
import { createAnnouncement } from "./actions";
import { Note, Panel } from "@/client/components/admin/ui/kit";
import { AUDIENCE_META, KIND_META } from "@/client/components/announcements/kinds";
import { Badge } from "@/client/components/ui/badge";
import { toRupees } from "@/shared/lib/currency";
import type { AnnouncementAudience, AnnouncementKind } from "@/shared/types/db";

export function AnnouncementForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [kind, setKind] = useState<AnnouncementKind>("update");
  const [audience, setAudience] = useState<AnnouncementAudience>("all");
  const [expiresOn, setExpiresOn] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    startTransition(async () => {
      const r = await createAnnouncement({ title, body, kind, audience, expiresOn });
      if (r.ok) {
        setTitle("");
        setBody("");
        setExpiresOn("");
        setMsg({ ok: true, text: "Published. It pops up the next time each user opens their dashboard." });
        router.refresh();
      } else {
        setMsg({ ok: false, text: r.error });
      }
    });
  }

  return (
    <div className="g">
      <Panel className="c7" title="New announcement">
        <form onSubmit={submit}>
          <div className="form">
            <label className="f w">
              Title
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value.slice(0, 120))}
                placeholder="e.g. New: weekly reports on your dashboard"
              />
            </label>
            <label className="f w">
              Message
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value.slice(0, 4000))}
                rows={5}
                placeholder="What changed, and what (if anything) users should do."
              />
            </label>
            <label className="f">
              Type
              <select value={kind} onChange={(e) => setKind(e.target.value as AnnouncementKind)}>
                {(Object.keys(KIND_META) as AnnouncementKind[]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_META[k].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="f">
              Show to
              <select value={audience} onChange={(e) => setAudience(e.target.value as AnnouncementAudience)}>
                {(Object.keys(AUDIENCE_META) as AnnouncementAudience[]).map((a) => (
                  <option key={a} value={a}>
                    {AUDIENCE_META[a]}
                  </option>
                ))}
              </select>
            </label>
            <label className="f">
              Hide after (optional)
              <input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
            </label>
          </div>
          {msg ? (
            <Note tone={msg.ok ? "ok" : "bad"} role="status">
              {msg.text}
            </Note>
          ) : null}
          <button type="submit" className="btn p mt-4" disabled={pending || title.trim().length < 3 || body.trim().length < 3}>
            <Megaphone className="ic" aria-hidden />
            {pending ? "Publishing…" : "Publish announcement"}
          </button>
        </form>
      </Panel>
      <Panel className="c5 max-[1180px]:!col-span-12" title="Preview" sub="How it pops up on a dashboard">
        <div className="letter !p-0">
          <header>
            <Badge tone={KIND_META[kind].tone}>{KIND_META[kind].label}</Badge>
            <span className="ml-2">Shown to: {AUDIENCE_META[audience]}</span>
          </header>
          <div className="[overflow-wrap:anywhere]">
            <b>{toRupees(title) || "Your title"}</b>
            {"\n"}
            {toRupees(body) || "Your message"}
          </div>
        </div>
      </Panel>
    </div>
  );
}
