"use client";

import { useState, useTransition } from "react";
import { Copy, Plus, ShieldCheck } from "lucide-react";
import { Note, Panel } from "@/client/components/admin/ui/kit";
import { Badge } from "@/client/components/ui/badge";
import {
  ACCESS_LEVELS,
  levelOf,
  PERMISSION_GROUPS,
  permissionLabel,
  type TeamMemberRow,
} from "@/shared/lib/team-access";
import {
  addTeamLogin,
  setTeamActive,
  setTeamPermissions,
  type NewLoginResult,
} from "./actions";

const levelLabel = (perms: string[], superAdmin: boolean) => {
  if (superAdmin) return "Super admin: everything";
  const l = levelOf(perms);
  return l === "custom"
    ? "Custom"
    : ACCESS_LEVELS.find((x) => x.key === l)!.label;
};

/** The level buttons and the permission ticks; the ticks follow the level, and any tick makes it "Custom". */
function PermissionPicker({
  value,
  onChange,
  name,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  name: string;
}) {
  const level = levelOf(value);
  const toggle = (k: string) =>
    onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k]);
  return (
    <div className="grid gap-3" data-permission-picker>
      <div
        className="grid gap-2 sm:grid-cols-2"
        role="radiogroup"
        aria-label="Access level"
      >
        {ACCESS_LEVELS.map((l) => (
          <label
            key={l.key}
            className={`flex cursor-pointer gap-2 rounded-lg border p-2.5 ${level === l.key ? "border-[var(--navy)] bg-[#e4edfb]" : "border-[#d5deea] bg-white"}`}
          >
            <input
              type="radio"
              name={`${name}-level`}
              checked={level === l.key}
              onChange={() => onChange([...l.perms])}
            />
            <span>
              <b className="block text-[14px] font-semibold">{l.label}</b>
              <small className="text-[12.5px] text-[var(--ink2,#5b6b80)]">
                {l.help}
              </small>
            </span>
          </label>
        ))}
      </div>
      <details open={level === "custom"}>
        <summary className="cursor-pointer text-[13.5px] font-medium">
          Choose each permission{level === "custom" ? " (custom)" : ""}
        </summary>
        <div className="mt-2 grid gap-3">
          {PERMISSION_GROUPS.map((g) => (
            <fieldset key={g.key}>
              <legend className="mb-1 text-[13px] font-semibold uppercase tracking-wide text-[var(--ink2,#5b6b80)]">
                {g.label}
              </legend>
              <div className="ticks">
                {g.perms.map((p) => (
                  <label key={p.key} title={p.help ?? undefined}>
                    <input
                      type="checkbox"
                      checked={value.includes(p.key)}
                      onChange={() => toggle(p.key)}
                      data-perm={p.key}
                    />
                    {p.label}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      </details>
    </div>
  );
}

function MemberRow({
  m,
  canManage,
  isMe,
}: {
  m: TeamMemberRow;
  canManage: boolean;
  isMe: boolean;
}) {
  const [perms, setPerms] = useState(m.perms);
  const [active, setActive] = useState(m.active);
  const [editing, setEditing] = useState<string[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();

  const save = () =>
    start(async () => {
      const next = editing ?? perms;
      const r = await setTeamPermissions(m.id, next);
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setPerms([...next].sort());
      setEditing(null);
      setMsg({ ok: true, text: "Saved. It applies from their next click." });
    });
  const flip = () =>
    start(async () => {
      if (
        active &&
        !window.confirm(
          `Switch off ${m.name}'s login? They won't be able to sign in until it's switched back on.`,
        )
      )
        return;
      const r = await setTeamActive(m.id, !active);
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setActive(!active);
      setMsg({
        ok: true,
        text: active ? "Login switched off." : "Login switched back on.",
      });
    });

  const changeable = canManage && !m.superAdmin;
  return (
    <>
      <tr data-team-row={m.name}>
        <td className="nm">
          {m.name}
          {isMe ? (
            <small className="ml-1 text-[12px] text-[var(--ink2,#5b6b80)]">
              (you)
            </small>
          ) : null}
        </td>
        <td className="[overflow-wrap:anywhere]">
          {m.email ?? (
            <span className="text-[var(--ink2,#5b6b80)]">No login</span>
          )}
        </td>
        <td data-access-level>
          <Badge
            tone={m.superAdmin ? "violet" : perms.length ? "blue" : "gray"}
          >
            {levelLabel(perms, m.superAdmin)}
          </Badge>
        </td>
        <td className="text-[13px]" data-perm-list>
          {m.superAdmin
            ? "Every permission, always"
            : perms.length
              ? perms.map(permissionLabel).join(" · ")
              : "Can view, can't change anything"}
        </td>
        <td>
          {m.hasLogin ? (
            <Badge tone={active ? "green" : "gray"}>
              {active ? "active" : "switched off"}
            </Badge>
          ) : (
            <span className="text-[13px]">—</span>
          )}
        </td>
        <td className="whitespace-nowrap">
          {changeable ? (
            <span className="flex gap-1.5">
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => setEditing(editing ? null : perms)}
                data-change-access
              >
                {editing ? "Close" : "Change access"}
              </button>
              {m.hasLogin && !isMe ? (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={flip}
                  data-switch-login
                >
                  {active ? "Switch off" : "Switch on"}
                </button>
              ) : null}
            </span>
          ) : null}
        </td>
      </tr>
      {editing || msg ? (
        <tr>
          <td colSpan={6}>
            {editing ? (
              <div className="grid gap-3 py-2" data-access-editor>
                <PermissionPicker
                  name={`m${m.id}`}
                  value={editing}
                  onChange={setEditing}
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn p"
                    disabled={busy}
                    onClick={save}
                    data-save-access
                  >
                    {busy ? "Saving…" : `Save ${m.name}'s access`}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => setEditing(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
            {msg ? (
              <Note
                tone={msg.ok ? "ok" : "bad"}
                role={msg.ok ? "status" : "alert"}
                data-team-msg
              >
                {msg.text}
              </Note>
            ) : null}
          </td>
        </tr>
      ) : null}
    </>
  );
}

function AddLogin({ members }: { members: TeamMemberRow[] }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [link, setLink] = useState("");
  const [perms, setPerms] = useState<string[]>([]);
  const [done, setDone] = useState<Extract<
    NewLoginResult,
    { ok: true }
  > | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, start] = useTransition();
  const noLogin = members.filter((m) => !m.hasLogin && !m.superAdmin);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await addTeamLogin({
        email,
        name,
        link: link ? Number(link) : null,
        perms,
      });
      if (!r.ok) return setError(r.error);
      setDone(r);
    });
  };

  if (done) {
    const message = `Your Sidana Ventures team login:\nSign in at ${window.location.origin}/teamonly\nEmail: ${done.email}\nOne-time password: ${done.password}\nYou'll choose your own password when you first sign in.`;
    return (
      <div data-team-login-done>
        <Panel title={`${done.name} can now sign in`}>
          <div className="grid max-w-[640px] gap-3">
            <p>
              Share these with them privately. The password is shown only now;
              they&apos;ll choose their own at first sign-in.
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt>Sign-in page</dt>
              <dd className="code">/teamonly</dd>
              <dt>Email</dt>
              <dd className="code" data-team-login-email>
                {done.email}
              </dd>
              <dt>One-time password</dt>
              <dd className="code" data-team-login-password>
                {done.password}
              </dd>
            </dl>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn"
                onClick={() =>
                  navigator.clipboard?.writeText(message).then(
                    () => setCopied(true),
                    () => setCopied(false),
                  )
                }
              >
                <Copy className="ic" aria-hidden />
                {copied ? "Copied" : "Copy message for them"}
              </button>
              {/* A full reload: the list then shows them. */}
              <button
                type="button"
                className="btn p"
                onClick={() => window.location.reload()}
              >
                Done
              </button>
            </div>
          </div>
        </Panel>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        className="btn p"
        onClick={() => setOpen(true)}
        data-add-team-login
      >
        <Plus className="ic" aria-hidden />
        Add a team login
      </button>
    );
  }
  return (
    <Panel title="Add a team login">
      <form onSubmit={submit} className="grid gap-4" data-team-login-form>
        <div className="form">
          <label className="f">
            <span>Email they&apos;ll sign in with</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="off"
            />
          </label>
          {noLogin.length ? (
            <label className="f">
              <span>Link to</span>
              <select value={link} onChange={(e) => setLink(e.target.value)}>
                <option value="">Someone new</option>
                {noLogin.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} (already owns startups or a mailbox)
                  </option>
                ))}
              </select>
              <small>
                Pick them if they&apos;re already on the team without a login.
              </small>
            </label>
          ) : null}
          {link ? null : (
            <label className="f">
              <span>Name</span>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
              />
              <small>As the team will see it in the CRM and the history.</small>
            </label>
          )}
        </div>
        <PermissionPicker name="new" value={perms} onChange={setPerms} />
        {error ? (
          <Note tone="bad" role="alert" data-team-login-error>
            {error}
          </Note>
        ) : null}
        <div className="flex gap-2">
          <button type="submit" className="btn p" disabled={busy}>
            {busy ? "Creating…" : "Create the login"}
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            Cancel
          </button>
        </div>
      </form>
    </Panel>
  );
}

export function TeamAccessPanel({
  members,
  canManage,
  meId,
}: {
  members: TeamMemberRow[];
  canManage: boolean;
  meId: number | null;
}) {
  return (
    <div className="grid gap-4" data-team-access>
      <Panel
        title="Team access"
        right={
          <span className="inline-flex items-center gap-1.5 text-[13px]">
            <ShieldCheck className="ic" aria-hidden />
            {canManage ? "You can change access" : "View only"}
          </span>
        }
      >
        <p className="mb-3 max-w-[80ch] text-[14px]">
          Everyone with a team login can see the whole panel. What they can{" "}
          <b>change</b> is set here: data, n8n settings, or the team itself. The
          super admin always has everything.
        </p>
        {canManage ? null : (
          <Note className="mb-3" data-team-view-only>
            Only the super admin, or someone they allow to manage the team, can
            add logins or change access.
          </Note>
        )}
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Login</th>
                <th>Access</th>
                <th>What they can change</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <MemberRow
                  key={m.id}
                  m={m}
                  canManage={canManage}
                  isMe={m.id === meId}
                />
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      {canManage ? <AddLogin members={members} /> : null}
    </div>
  );
}
