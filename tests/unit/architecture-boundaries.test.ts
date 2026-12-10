import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const importsOf = (file: string) =>
  [...readFileSync(file, "utf8").matchAll(/(?:from\s+|import\s*\(\s*|^import\s+)["']([^"']+)["']/gm)].map((m) => m[1]);

function violations(dir: string, forbidden: RegExp): string[] {
  return sourceFiles(dir).flatMap((file) =>
    importsOf(file)
      .filter((spec) => forbidden.test(spec))
      .map((spec) => `${file} imports ${spec}`),
  );
}

describe("client, server and shared boundaries", () => {
  it("shared code imports neither client nor server code", () => {
    expect(violations("src/shared", /^@\/(client|server|app)\//)).toEqual([]);
  });

  it("client code never imports server code, even for types", () => {
    expect(violations("src/client", /^@\/server\//)).toEqual([]);
  });

  it("server code never imports client or page code", () => {
    expect(violations("src/server", /^@\/(client|app)\//)).toEqual([]);
  });

  it('no "use client" file imports server code', () => {
    const files = sourceFiles("src").filter((f) => /^\s*["']use client["']/.test(readFileSync(f, "utf8")));
    expect(files.length).toBeGreaterThan(0);
    const bad = files.flatMap((f) => importsOf(f).filter((s) => s.startsWith("@/server/")).map((s) => `${f} imports ${s}`));
    expect(bad).toEqual([]);
  });

  // The Edge middleware also uses resilient-fetch, which holds no secrets.
  const EDGE_SAFE = new Set([path.join("src", "server", "integrations", "supabase", "resilient-fetch.ts")]);

  it("server modules can't be bundled for the browser", () => {
    const unmarked = sourceFiles("src/server").filter(
      (f) => !EDGE_SAFE.has(f) && !/^import "server-only";/m.test(readFileSync(f, "utf8")),
    );
    expect(unmarked).toEqual([]);
  });

  it("the old folders stay gone", () => {
    expect(existsSync("src/lib")).toBe(false);
    expect(existsSync("src/components")).toBe(false);
  });
});

describe("one source for every number (v1 database, goal B3)", () => {
  const V1 = path.join("src", "server", "data", "v1");
  const outsideV1 = () => sourceFiles("src").filter((f) => !f.startsWith(V1 + path.sep));

  // Tables that exist only in the v1 design (db/migrations/0002-0006). Today's tables are not listed.
  const V1_TABLES = [
    "deals", "deal_messages", "deal_events", "investor_contacts", "investor_criteria", "startup_pitch",
    "startup_documents", "meeting_notes", "team_members", "team_permissions", "mailboxes", "audit_log",
    "workflow_controls", "send_limits", "startup_visibility", "founder_hidden_items", "visibility_template",
  ];

  it("only src/server/data/v1 reads the v1 tables", () => {
    const pattern = new RegExp(`\\.from\\(\\s*["'\`](${V1_TABLES.join("|")})["'\`]`);
    expect(outsideV1().filter((f) => pattern.test(readFileSync(f, "utf8")))).toEqual([]);
  });

  it("only src/server/data/v1 calls the shared number functions", () => {
    const pattern = /\.rpc\(\s*["'`](startup_summary|startup_meetings|investor_summary|deal_board|daily_report)["'`]/;
    expect(outsideV1().filter((f) => pattern.test(readFileSync(f, "utf8")))).toEqual([]);
  });
});

describe("investor privacy (Phase 2)", () => {
  // Pass reasons and revisit triggers are for the investor and Sidana's team only.
  it("no founder page or founder data function reads pass reasons or triggers", () => {
    const founderCode = [...sourceFiles("src/app/(founder)"), ...sourceFiles("src/server/data/founder")].filter(
      (f) => !f.endsWith(path.join("financials", "actions.ts")),
    );
    const leaks = founderCode.filter((f) => /investor_passes|investor_deal_triggers|investor_notifications|getPasses|getTriggers/.test(readFileSync(f, "utf8")));
    expect(leaks).toEqual([]);
  });

  it("the founder upload only runs the check, it never reads the triggers back", () => {
    const src = readFileSync(path.join("src", "app", "(founder)", "financials", "actions.ts"), "utf8");
    expect(src).not.toMatch(/investor_deal_triggers|getTriggers|getPasses/);
  });
});
