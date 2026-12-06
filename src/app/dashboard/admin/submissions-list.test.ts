import { beforeEach, describe, expect, it, vi } from "vitest";

type Call = { m: string; args: unknown[] };
const st = vi.hoisted(() => ({
  calls: [] as { m: string; args: unknown[] }[],
  result: { data: [] as unknown[], error: null as null | { message: string }, count: 0 },
  detail: null as Record<string, unknown> | null,
  allowed: null as Set<string> | null,
  programIds: null as string[] | null,
  denied: false,
}));

vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/analytics/log-event", () => ({ logActivityEvent: () => {} }));
vi.mock("@/lib/notifications", () => ({ notifyFeedback: () => {} }));
vi.mock("@/lib/admin-core/announcements", () => ({ postAnnouncement: () => {} }));
vi.mock("@/lib/email", () => ({ sendCertificateEmail: () => {} }));
vi.mock("@/lib/ta-changes", () => ({ learnerName: () => "", recordIfAssistant: () => {} }));

function builder(table: string) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "not", "in", "order", "range"]) {
    q[m] = (...args: unknown[]) => {
      st.calls.push({ m: `${table}.${m}`, args });
      return q;
    };
  }
  q.maybeSingle = async () => ({ data: st.detail });
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(st.result).then(ok);
  return q;
}

vi.mock("./actions-shared", () => ({
  // The real requireAdmin throws in preview-as-student; that gate is covered in actions-shared.test.ts.
  requireAdmin: async () => {
    if (st.denied) throw new Error("Exit student preview to make changes.");
    return { svc: { from: builder }, role: "admin", isMaster: false };
  },
  requireCapability: async () => ({}),
  logAdminAccess: () => {},
  resolveProgramForActor: async () => "prog1",
  allowedTrackSlugsForActor: async () => st.allowed,
  allowedProgramIdsForActor: () => st.programIds,
}));

import { listSubmissions, getSubmissionDetail } from "./actions-misc";

const names = (calls: Call[]) => calls.map((c) => c.m);
const arg = (m: string) => st.calls.find((c) => c.m === m)?.args;

beforeEach(() => {
  st.calls = [];
  st.result = { data: [], error: null, count: 0 };
  st.detail = null;
  st.allowed = null;
  st.programIds = null;
  st.denied = false;
});

describe("listSubmissions", () => {
  it("selects light columns only, with an exact count", () => {
    return listSubmissions("catalyst").then(() => {
      const [cols, opts] = arg("submissions.select") as [string, { count: string }];
      expect(cols).not.toContain("*");
      const top = cols.replace(/\([^)]*\)/g, "").replace(/students!\w+/, "students");
      for (const heavy of ["description", "links", "files", "prompt_responses", "email", "student_id"]) {
        expect(top).not.toContain(heavy);
      }
      expect(cols).not.toContain("email");
      expect(opts).toEqual({ count: "exact" });
    });
  });

  it("caps at 50, newest first, and pages by offset", async () => {
    await listSubmissions("catalyst", { offset: 50 });
    expect(arg("submissions.range")).toEqual([50, 99]);
    expect(st.calls.filter((c) => c.m === "submissions.order").map((c) => c.args)).toEqual([
      ["submitted_at", { ascending: false }],
      ["id", { ascending: false }],
    ]);
  });

  it("filters course and week on the server and scopes to the program", async () => {
    await listSubmissions("catalyst", { track: "ai-literacy", week: 3 });
    const eqs = st.calls.filter((c) => c.m === "submissions.eq").map((c) => c.args);
    expect(eqs).toContainEqual(["program_id", "prog1"]);
    expect(eqs).toContainEqual(["track_slug", "ai-literacy"]);
    expect(eqs).toContainEqual(["week_number", 3]);
  });

  it("returns rows plus the total, mapping name and feedback count", async () => {
    st.result = {
      error: null,
      count: 116,
      data: [
        {
          id: "s1",
          track_slug: "t",
          week_number: 2,
          session_number: null,
          submitted_at: "2026-12-01T00:00:00Z",
          students: { first_name: "Ada", last_name: "L" },
          submission_feedback: [{ count: 2 }],
        },
      ],
    };
    const page = await listSubmissions("catalyst");
    expect(page.total).toBe(116);
    expect(page.rows).toEqual([
      {
        id: "s1",
        student_name: "Ada L",
        track_slug: "t",
        week_number: 2,
        session_number: 1,
        submitted_at: "2026-12-01T00:00:00Z",
        feedback_count: 2,
      },
    ]);
  });

  it("limits a scoped actor to their tracks, and refuses a track outside them", async () => {
    st.allowed = new Set(["a", "b"]);
    await listSubmissions("catalyst");
    expect(arg("submissions.in")).toEqual(["track_slug", ["a", "b"]]);

    st.calls = [];
    const out = await listSubmissions("catalyst", { track: "z" });
    expect(out).toEqual({ rows: [], total: 0 });
    expect(names(st.calls)).toEqual([]);

    st.allowed = new Set();
    expect(await listSubmissions("catalyst")).toEqual({ rows: [], total: 0 });
  });

  it("does not load anything in preview-as-student", async () => {
    st.denied = true;
    await expect(listSubmissions("catalyst")).rejects.toThrow(/preview/);
    expect(st.calls).toEqual([]);
  });
});

describe("getSubmissionDetail", () => {
  const row = {
    id: "s1",
    program_id: "prog1",
    track_slug: "a",
    description: "d",
    links: null,
    files: null,
    prompt_responses: { q: "a" },
  };

  it("returns the body for an in-scope row and drops scoping columns", async () => {
    st.detail = row;
    st.programIds = ["prog1"];
    st.allowed = new Set(["a"]);
    expect(await getSubmissionDetail("s1")).toEqual({
      id: "s1",
      description: "d",
      links: [],
      files: [],
      prompt_responses: { q: "a" },
    });
  });

  it("returns null for another program or an out-of-scope track", async () => {
    st.detail = row;
    st.programIds = ["other"];
    expect(await getSubmissionDetail("s1")).toBeNull();
    st.programIds = ["prog1"];
    st.allowed = new Set(["b"]);
    expect(await getSubmissionDetail("s1")).toBeNull();
  });

  it("is blocked in preview-as-student", async () => {
    st.denied = true;
    await expect(getSubmissionDetail("s1")).rejects.toThrow(/preview/);
  });
});
