import { describe, expect, it, vi } from "vitest";

// Records every filter applied to each table so we can assert the announcements
// read is scoped to the viewer's program (brand split audit row 14).
const calls: { table: string; eq: [string, unknown][] }[] = [];

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from(table: string) {
      const rec = { table, eq: [] as [string, unknown][] };
      calls.push(rec);
      const b: Record<string, unknown> = {};
      for (const m of ["select", "gt", "or", "order", "limit", "in", "is", "not", "gte", "lte"]) b[m] = () => b;
      b.eq = (col: string, val: unknown) => {
        rec.eq.push([col, val]);
        return b;
      };
      b.then = (resolve: (v: { data: unknown[] }) => unknown) => resolve({ data: [] });
      return b;
    },
  }),
}));

import { getWhatsNew } from "./whats-new";

describe("getWhatsNew announcements", () => {
  it("only reads announcements for the viewer's program", async () => {
    calls.length = 0;
    await getWhatsNew({
      userId: "u1",
      programId: "program-bgc",
      tracks: [{ slug: "t1", name: "T1" } as never],
      now: new Date("2026-12-12T00:00:00Z"),
    });
    const ann = calls.find((c) => c.table === "announcements");
    expect(ann).toBeTruthy();
    expect(ann!.eq).toContainEqual(["program_id", "program-bgc"]);
  });
});
