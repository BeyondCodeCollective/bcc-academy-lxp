import { beforeEach, describe, expect, it, vi } from "vitest";

// One fake user per test. Each table read resolves from `tables`; programs
// maps the collected ids back to slugs.
let claims: { sub: string; email?: string } | null = null;
let tables: Record<string, { data: unknown; error: unknown }> = {};
const reads: string[] = [];
const PROGRAMS: Record<string, string> = { "p-forte": "forte", "p-bgc": "bgc", "p-cat": "catalyst", "p-mass": "mass" };

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getClaims: async () => ({ data: claims ? { claims } : null }) } }),
  createServiceClient: () => ({
    from: (table: string) => {
      reads.push(table);
      let ids: string[] = [];
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = () => b;
      b.in = (_col: string, v: string[]) => ((ids = v), b);
      b.maybeSingle = async () => tables[table];
      b.then = (ok: (v: unknown) => void) =>
        ok(
          table === "programs"
            ? tables.programs ?? { data: ids.map((id) => ({ slug: PROGRAMS[id] })), error: null }
            : tables[table],
        );
      return b;
    },
  }),
}));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/auth/admins", () => ({ isMasterEmail: (e: string | null) => e === "master@example.org" }));

import { mayUseProgramOverride } from "./override-entitlement";

let n = 0;
function user(role: string, home: string | null, rows: { grants?: string[]; enrolled?: string[]; teaching?: string[] } = {}) {
  // Fresh id per test so the cross-request cache never leaks between cases.
  claims = { sub: `user-${++n}`, email: `u${n}@example.org` };
  const list = (ids: string[] = []) => ({ data: ids.map((program_id) => ({ program_id })), error: null });
  tables = {
    students: { data: { role, program_id: home }, error: null },
    staff_program_access: list(rows.grants),
    student_tracks: list(rows.enrolled),
    instructor_tracks: list(rows.teaching),
  };
}

beforeEach(() => {
  claims = null;
  tables = {};
  reads.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("mayUseProgramOverride", () => {
  it("signed out: only the public ?as= preview contexts", async () => {
    expect(await mayUseProgramOverride("marketing")).toBe(true);
    expect(await mayUseProgramOverride("catalyst")).toBe(true);
    expect(await mayUseProgramOverride("forte")).toBe(false);
    expect(reads).toEqual([]);
  });

  it("learner: programs they are enrolled in, not others", async () => {
    user("student", null, { enrolled: ["p-forte"] });
    expect(await mayUseProgramOverride("forte")).toBe(true);
    expect(await mayUseProgramOverride("bgc")).toBe(false);
  });

  it("staff: home program plus staff_program_access grants", async () => {
    user("admin", "p-cat", { grants: ["p-bgc"] });
    expect(await mayUseProgramOverride("catalyst")).toBe(true);
    expect(await mayUseProgramOverride("bgc")).toBe(true);
    expect(await mayUseProgramOverride("forte")).toBe(false);
  });

  it("instructor: programs of assigned tracks", async () => {
    user("instructor", "p-cat", { teaching: ["p-mass"] });
    expect(await mayUseProgramOverride("mass")).toBe(true);
  });

  it("super_admin and master: any program", async () => {
    user("super_admin", null);
    expect(await mayUseProgramOverride("forte")).toBe(true);
    user("student", null);
    claims = { sub: claims!.sub, email: "master@example.org" };
    expect(await mayUseProgramOverride("bgc")).toBe(true);
  });

  it("fails closed when a read errors", async () => {
    user("admin", "p-cat");
    tables.staff_program_access = { data: null, error: { message: "boom" } };
    expect(await mayUseProgramOverride("catalyst")).toBe(false);
  });

  it("serves a positive from cache but re-reads on a miss (fresh enrollment)", async () => {
    user("student", null, { enrolled: ["p-forte"] });
    expect(await mayUseProgramOverride("forte")).toBe(true);
    reads.length = 0;
    expect(await mayUseProgramOverride("forte")).toBe(true);
    expect(reads).toEqual([]);

    tables.student_tracks = { data: [{ program_id: "p-forte" }, { program_id: "p-bgc" }], error: null };
    expect(await mayUseProgramOverride("bgc")).toBe(true);
  });
});
