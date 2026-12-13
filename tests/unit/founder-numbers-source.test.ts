import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { founderNumbersSource } from "@/server/data/v1/founder-source";

function fakeDb(result: { data: unknown; error: unknown }): SupabaseClient {
  const q = { select: () => q, eq: () => q, maybeSingle: async () => result };
  return { from: () => q } as unknown as SupabaseClient;
}

describe("founder dashboard numbers switch", () => {
  it("is the sheet when no row is set", async () => {
    expect(await founderNumbersSource(fakeDb({ data: null, error: null }))).toBe("sheet");
  });
  it("is the database only for the exact value", async () => {
    expect(await founderNumbersSource(fakeDb({ data: { value: "database" }, error: null }))).toBe("database");
    expect(await founderNumbersSource(fakeDb({ data: { value: "Database" }, error: null }))).toBe("sheet");
    expect(await founderNumbersSource(fakeDb({ data: { value: true }, error: null }))).toBe("sheet");
  });
  it("falls back to the sheet when the read fails", async () => {
    expect(await founderNumbersSource(fakeDb({ data: null, error: { message: "boom" } }))).toBe("sheet");
  });
});
