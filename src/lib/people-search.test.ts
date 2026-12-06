import { describe, expect, it } from "vitest";
import {
  PAGE_CAP,
  RECENT_LEARNER_CAP,
  isDefaultQuery,
  matchingStudentIds,
  parsePeopleQuery,
  peopleTrackScope,
  peopleVisibleTracks,
  searchPeople,
  searchTokens,
  type PeopleScope,
} from "./people-search";

type Call = { table: string; select: string; opts?: { count?: string; head?: boolean }; ops: [string, ...unknown[]][] };

/** Recording stand-in for the supabase-js query builder. */
function fakeSvc(respond: (c: Call) => { data?: unknown[]; count?: number }) {
  const calls: Call[] = [];
  const svc = {
    from(table: string) {
      const call: Call = { table, select: "", ops: [] };
      const chain: Record<string, unknown> = {};
      for (const op of ["eq", "neq", "in", "or", "not", "order", "limit", "is"]) {
        chain[op] = (...args: unknown[]) => {
          call.ops.push([op, ...args]);
          return chain;
        };
      }
      chain.select = (select: string, opts?: Call["opts"]) => {
        call.select = select;
        call.opts = opts;
        return chain;
      };
      chain.then = (resolve: (v: unknown) => unknown) => {
        calls.push(call);
        const r = respond(call);
        return Promise.resolve({ data: r.data ?? [], count: r.count ?? null, error: null }).then(resolve);
      };
      return chain;
    },
  };
  return { svc: svc as never, calls };
}

const scope: PeopleScope = {
  programIds: ["prog-1"],
  programTrackSlugs: ["sec-plus", "net-plus"],
  trackScope: null,
  actorId: "actor",
};
const student = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  first_name: "A",
  last_name: id,
  email: `${id}@x.org`,
  role: "student",
  is_staff: false,
  ...extra,
});

const has = (c: Call, op: string, ...args: unknown[]) =>
  c.ops.some((o) => o[0] === op && args.every((a, i) => JSON.stringify(o[i + 1]) === JSON.stringify(a)));
const studentRowQueries = (calls: Call[]) =>
  calls.filter((c) => c.table === "students" && !c.opts?.head && c.select.startsWith("id, first_name"));
const headCounts = (calls: Call[]) => calls.filter((c) => c.opts?.head);

describe("parsePeopleQuery", () => {
  it("defaults and trims", () => {
    expect(parsePeopleQuery({}, ["a"])).toEqual({ q: "", role: "all", track: "all" });
    expect(parsePeopleQuery({ q: "  jo  " }, []).q).toBe("jo");
  });
  it("rejects unknown roles and tracks", () => {
    const q = parsePeopleQuery({ role: "owner", track: "not-mine" }, ["a"]);
    expect(q.role).toBe("all");
    expect(q.track).toBe("all");
    expect(parsePeopleQuery({ role: "instructor", track: "a" }, ["a"])).toMatchObject({ role: "instructor", track: "a" });
  });
  it("isDefaultQuery is true only with nothing set", () => {
    expect(isDefaultQuery({ q: "", role: "all", track: "all" })).toBe(true);
    expect(isDefaultQuery({ q: "x", role: "all", track: "all" })).toBe(false);
    expect(isDefaultQuery({ q: "", role: "student", track: "all" })).toBe(false);
  });
});

describe("searchTokens", () => {
  it("splits words and strips filter-breaking characters", () => {
    expect(searchTokens("jane  doe")).toEqual(["jane", "doe"]);
    expect(searchTokens("a,b),or=(id.eq.1")).toEqual(["a", "b", "or=", "id.eq.1"]);
    expect(searchTokens('50%"x*\\')).toEqual(["50", "x"]);
  });
});

describe("track scope helpers", () => {
  it("intersects a grant and an instructor's assignments", () => {
    expect(peopleTrackScope(null, [])).toBeNull();
    expect(peopleTrackScope(["a", "b"], [])).toEqual(["a", "b"]);
    expect(peopleTrackScope(null, ["b"])).toEqual(["b"]);
    expect(peopleTrackScope(["a", "b"], ["b", "c"])).toEqual(["b"]);
  });
  it("limits valid track filters to what the actor may see", () => {
    expect(peopleVisibleTracks(["a", "b", "c"], null, ["b"])).toEqual(["b"]);
    expect(peopleVisibleTracks(["a", "b", "c"], null, [])).toEqual(["a", "b", "c"]);
  });
});

describe("searchPeople", () => {
  it("default view: staff plus the most recently active learners, with enrollments for those people only", async () => {
    const { svc, calls } = fakeSvc((c) => {
      if (c.table === "student_tracks" && c.select === "student_id") return { data: [{ student_id: "stray" }] };
      if (c.table === "students" && c.select === "id" && !c.opts?.head) return { data: [{ id: "stray" }] };
      if (c.opts?.head) return { count: has(c, "eq", "role", "student") ? 189 : 24 };
      if (c.table === "students" && has(c, "or", "role.neq.student,is_staff.eq.true")) {
        return { data: [student("t1", { role: "instructor" }), student("t2", { role: "admin" })] };
      }
      if (c.table === "students") return { data: [student("s1"), student("s2")] };
      return { data: [] };
    });
    const r = await searchPeople(svc, scope, { q: "", role: "all", track: "all" });

    expect(r.mode).toBe("default");
    expect(r.students.map((s) => s.id)).toEqual(["t1", "t2", "s1", "s2"]);
    expect(r.counts).toEqual({ joined: 189, staff: 24 });
    expect(r.total).toBe(213);

    const [staffQ, recentQ] = studentRowQueries(calls);
    expect(has(staffQ, "limit", PAGE_CAP)).toBe(true);
    expect(has(recentQ, "limit", RECENT_LEARNER_CAP)).toBe(true);
    expect(has(recentQ, "eq", "role", "student")).toBe(true);
    expect(has(recentQ, "order", "last_activity_at", { ascending: false, nullsFirst: false })).toBe(true);

    // Enrollments are fetched only for the ids on screen.
    const st = calls.find((c) => c.table === "student_tracks" && c.select.startsWith("id,"));
    expect(st?.ops.find((o) => o[0] === "in" && o[1] === "student_id")?.[2]).toEqual(["t1", "t2", "s1", "s2"]);
    expect(has(st!, "in", "track_slug", ["sec-plus", "net-plus"])).toBe(true);
    const it = calls.find((c) => c.table === "instructor_tracks");
    expect(it?.ops.find((o) => o[0] === "in" && o[1] === "student_id")?.[2]).toEqual(["t1", "t2", "s1", "s2"]);
  });

  it("scopes to the program, super admins, enrollment strays and excludes test accounts", async () => {
    const { svc, calls } = fakeSvc((c) => {
      if (c.table === "student_tracks" && c.select === "student_id") return { data: [{ student_id: "stray" }] };
      if (c.table === "students" && c.select === "id" && !c.opts?.head) return { data: [{ id: "stray" }] };
      return { data: [] };
    });
    await searchPeople(svc, scope, { q: "", role: "all", track: "all" });
    const rowQ = studentRowQueries(calls)[0];
    expect(has(rowQ, "eq", "is_test", false)).toBe(true);
    expect(has(rowQ, "or", "program_id.in.(prog-1),role.eq.super_admin,id.in.(stray)")).toBe(true);
  });

  it("search matches name and email, every word must match, and is ordered and capped", async () => {
    const { svc, calls } = fakeSvc((c) => {
      if (c.opts?.head) return { count: 2 };
      if (c.table === "students" && c.select.startsWith("id, first_name")) return { data: [student("m1"), student("m2")] };
      return { data: [] };
    });
    const r = await searchPeople(svc, scope, { q: "jane doe", role: "all", track: "all" });
    expect(r.mode).toBe("search");
    const rowQ = studentRowQueries(calls)[0];
    expect(has(rowQ, "or", "first_name.ilike.%jane%,last_name.ilike.%jane%,email.ilike.%jane%")).toBe(true);
    expect(has(rowQ, "or", "first_name.ilike.%doe%,last_name.ilike.%doe%,email.ilike.%doe%")).toBe(true);
    expect(has(rowQ, "limit", PAGE_CAP)).toBe(true);
    // Count queries carry the same filter, so "N of M" describes everyone matching.
    for (const h of headCounts(calls).filter((c) => c.table === "students")) {
      expect(has(h, "or", "first_name.ilike.%jane%,last_name.ilike.%jane%,email.ilike.%jane%")).toBe(true);
    }
  });

  it("reports the total across all matches while returning at most one page", async () => {
    const page = Array.from({ length: PAGE_CAP }, (_, i) => student(`p${i}`));
    const { svc } = fakeSvc((c) => {
      if (c.opts?.head) return { count: has(c, "eq", "role", "student") ? 120 : 5 };
      if (c.table === "students" && c.select.startsWith("id, first_name")) return { data: page };
      return { data: [] };
    });
    const r = await searchPeople(svc, scope, { q: "a", role: "all", track: "all" });
    expect(r.students).toHaveLength(PAGE_CAP);
    expect(r.total).toBe(125);
    expect(r.counts).toEqual({ joined: 120, staff: 5 });
  });

  it("role filter narrows rows and counts", async () => {
    const { svc, calls } = fakeSvc(() => ({ data: [] }));
    await searchPeople(svc, scope, { q: "", role: "instructor", track: "all" });
    for (const c of calls.filter((x) => x.table === "students" && x.select.startsWith("id"))) {
      expect(has(c, "eq", "role", "instructor")).toBe(true);
    }
  });

  it("track filter joins on enrollment instead of loading ids", async () => {
    const { svc, calls } = fakeSvc(() => ({ data: [] }));
    await searchPeople(svc, scope, { q: "", role: "all", track: "sec-plus" });
    const rowQ = studentRowQueries(calls)[0];
    expect(rowQ.select).toContain("student_tracks!inner");
    expect(has(rowQ, "eq", "student_tracks.track_slug", "sec-plus")).toBe(true);
  });

  it("an instructor or course-scoped grant sees only people enrolled in permitted courses", async () => {
    const { svc, calls } = fakeSvc(() => ({ data: [] }));
    await searchPeople(svc, { ...scope, trackScope: ["sec-plus"] }, { q: "", role: "all", track: "all" });
    const rowQ = studentRowQueries(calls)[0];
    expect(has(rowQ, "in", "student_tracks.track_slug", ["sec-plus"])).toBe(true);
    // No program-wide OR when narrowed: stray lookup is skipped too.
    expect(rowQ.ops.some((o) => o[0] === "or" && String(o[1]).startsWith("program_id.in"))).toBe(false);
    expect(calls.some((c) => c.table === "student_tracks" && c.select === "student_id")).toBe(false);
  });

  it("does not query enrollments when nobody matches", async () => {
    const { svc, calls } = fakeSvc(() => ({ data: [] }));
    const r = await searchPeople(svc, scope, { q: "zzz", role: "all", track: "all" });
    expect(r.students).toEqual([]);
    expect(calls.some((c) => c.table === "student_tracks" && c.select.startsWith("id,"))).toBe(false);
  });
});

describe("matchingStudentIds (bulk assign)", () => {
  it("returns learner ids for the filter and flags truncation", async () => {
    const ids = Array.from({ length: 1001 }, (_, i) => ({ id: `s${i}` }));
    const { svc, calls } = fakeSvc((c) => (c.table === "students" && c.select.startsWith("id, student_tracks") ? { data: ids } : { data: [] }));
    const r = await matchingStudentIds(svc, scope, { q: "x", role: "all", track: "sec-plus" });
    expect(r.ids).toHaveLength(1000);
    expect(r.truncated).toBe(true);
    const q = calls.filter((c) => c.table === "students").pop()!;
    expect(has(q, "eq", "role", "student")).toBe(true);
    expect(has(q, "eq", "student_tracks.track_slug", "sec-plus")).toBe(true);
  });
});
