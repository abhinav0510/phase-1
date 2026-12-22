// Team access: what each permission means in plain words, grouped as the Team access screen shows
// them, and the ready-made access levels. The keys are the database's (db/migrations/0002).

export const PERMISSION_GROUPS = [
  {
    key: "data",
    label: "Change data",
    perms: [
      { key: "records.edit", label: "Edit startups, investors and deals", help: "In the CRM, and the panel's own changes: announcements, investor access, profile reviews, emails to startups, founder passwords." },
      { key: "startups.onboard", label: "Add startups", help: "Add a startup and create its founder login, and use drafts." },
      { key: "visibility.manage", label: "Choose what founders see", help: null },
      { key: "queue.manage", label: "Hold or release queued emails", help: null },
      { key: "matching.run", label: "Run matching again", help: null },
      { key: "thesis.approve", label: "Approve thesis changes", help: null },
    ],
  },
  {
    key: "n8n",
    label: "n8n settings",
    perms: [
      { key: "controls.pause", label: "Pause and resume deal sharing", help: "The pause switches the workflows read." },
      { key: "controls.caps", label: "Change sending limits and timings", help: "Daily limits, follow-up gaps and the other workflow settings, up to the safe limit." },
      { key: "controls.caps_above_safe", label: "Set limits above the safe limit", help: null },
      { key: "templates.edit", label: "Edit the email templates", help: "The subject and text of the emails the workflows send. Used from the next email." },
    ],
  },
  {
    key: "team",
    label: "Team",
    perms: [{ key: "admins.manage", label: "Manage the team", help: "Add team logins, choose what each person may do, switch logins off." }],
  },
] as const;

export type PermissionKey = (typeof PERMISSION_GROUPS)[number]["perms"][number]["key"];
export const ALL_PERMISSIONS: PermissionKey[] = PERMISSION_GROUPS.flatMap((g) => g.perms.map((p) => p.key));
const group = (k: string) => PERMISSION_GROUPS.find((g) => g.key === k)!.perms.map((p) => p.key) as PermissionKey[];

export const ACCESS_LEVELS = [
  { key: "view", label: "View only", help: "Sees everything, changes nothing.", perms: [] as PermissionKey[] },
  { key: "data", label: "Edit data", help: "Changes data; can't change n8n settings or the team.", perms: group("data") },
  { key: "data_n8n", label: "Edit data and n8n settings", help: "Everything except managing the team.", perms: [...group("data"), ...group("n8n")] },
  { key: "all", label: "Everything, including the team", help: "Also adds logins and sets what others may do.", perms: ALL_PERMISSIONS },
] as const;

export type AccessLevel = (typeof ACCESS_LEVELS)[number]["key"] | "custom";

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((k) => b.includes(k));

/** The ready-made level these permissions match, or "custom". Unknown keys are ignored. */
export function levelOf(perms: readonly string[]): AccessLevel {
  const known = perms.filter((k) => (ALL_PERMISSIONS as string[]).includes(k));
  return ACCESS_LEVELS.find((l) => same(l.perms, known))?.key ?? "custom";
}

const LABELS = new Map<string, string>(PERMISSION_GROUPS.flatMap((g) => g.perms.map((p) => [p.key, p.label] as [string, string])));
export const permissionLabel = (k: string) => LABELS.get(k) ?? k;

export interface TeamMemberRow {
  id: number;
  name: string;
  email: string | null;
  hasLogin: boolean;
  active: boolean;
  superAdmin: boolean;
  perms: string[];
}
