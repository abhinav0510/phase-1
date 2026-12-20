/** Colours of the admin graphs. One meaning keeps one colour on every page. */
export const COL = ["#1f84c9", "#f08c2e", "#3c8f2d", "#7a5bd6", "#e2557a"] as const;
/** Light to dark, for "how many" grids. */
export const RAMP = ["#eef3f9", "#cfe2f3", "#9cc7e8", "#5ba3d6", "#1f84c9", "#0a5a98"] as const;
/** On the navy card. */
export const HERO = { shared: "#4aa8e8", replies: "#6dc958" } as const;
export const GREY = "#98a6bb";

export const STARTUP_STATUS_COLOR: Record<string, string> = {
  live: "#3c8f2d",
  a1_ready: "#1f84c9",
  a2_waiting: "#f08c2e",
  term_sheet: "#7a5bd6",
  closed: "#43536c",
  silent: "#98a6bb",
  blocked: "#e2557a",
  mandate_closed: "#c9d3dd",
};
export const BUCKET_COLOR: Record<string, string> = {
  HOT10: "#0a5a98",
  A: "#1f84c9",
  B: "#5ba3d6",
  C: "#9cc7e8",
  UNASSIGNED: "#c9d3dd",
};
export const INVESTOR_STATUS_COLOR: Record<string, string> = {
  active: "#3c8f2d",
  engaged: "#1f84c9",
  pending: "#f08c2e",
  paused: "#7a5bd6",
  passed_all: "#98a6bb",
  do_not_contact: "#e2557a",
};
export const MATCH_STATE_COLOR: Record<string, string> = {
  queued: "#1f84c9",
  sent: "#3c8f2d",
  paused: "#7a5bd6",
  tracker_only: "#f08c2e",
  not_queued: "#98a6bb",
};
/** Deal responses (the categories in src/shared/lib/deal-sharing.ts). */
export const CATEGORY_COLOR: Record<string, string> = {
  meeting: "#3c8f2d",
  tobook: "#86c46f",
  interested: "#1f84c9",
  passed: "#e2557a",
  referred: "#7a5bd6",
  other: "#f08c2e",
  bounced: "#7d8a99",
  none: "#c9d3dd",
};

export const colorOf = (map: Record<string, string>, key: string | null | undefined) => map[key ?? ""] ?? GREY;

export const rampAt = (v: number, max: number) => (v ? RAMP[Math.max(1, Math.ceil((v / max) * 5))] : RAMP[0]);
export const inkOn = (v: number, max: number) => (v && Math.ceil((v / max) * 5) >= 4 ? "#fff" : "#16233b");
