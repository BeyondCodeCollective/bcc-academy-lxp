import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { fakeSvc, type FakeTables } from "./fake-db";
import { exportTools, activeHeader, exportFileName, statusOf, progressPct, fmtDate, monthOf, EXPORT_COLUMNS } from "./tools-export";
import { narrowToGrantedAdminPrograms } from "./scope";
import type { AssistantContext, ScopedProgram } from "./shared";

const FORTE: ScopedProgram = { id: "p-forte", slug: "forte", name: "Upskill Bahamas" };
const BGC: ScopedProgram = { id: "p-bgc", slug: "bgc", name: "Black Girls Code" };

const stu = (id: string, over: Record<string, unknown> = {}) => ({
  id, first_name: id.toUpperCase(), last_name: "Z", email: `${id}@x.org`, is_test: false, is_staff: false,
  last_activity_at: null, last_seen_at: null, ...over,
});
const enr = (id: string) => ({ student_id: id, track_slug: "ai-literacy", program_id: "p-forte", created_at: "2026-11-05T15:00:00Z" });

function build(tables: FakeTables, programs: ScopedProgram[]) {
  const ctx: AssistantContext = {
    svc: fakeSvc(tables), programs, programIds: programs.map((p) => p.id), courses: [{ slug: "ai-literacy", name: "AI Literacy" }],
    table: null, link: null, toolsUsed: [], logAccess: vi.fn(),
  };
  return ctx;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (ctx: AssistantContext, args: Record<string, unknown> = {}) => (exportTools(ctx).monthly_user_export as any).execute(args, { toolCallId: "t", messages: [] });

const tables = (): FakeTables => ({
  students: [
    stu("a", { last_activity_at: "2026-12-10T10:00:00Z" }), stu("b"), stu("c", { last_seen_at: "2026-11-20T10:00:00Z" }),
    stu("t", { is_test: true }), stu("s", { is_staff: true }),
  ],
  student_tracks: ["a", "b", "c", "t", "s"].map(enr),
  week_progress: [
    { user_id: "a", program_id: "p-forte", track_slug: "ai-literacy", week_number: 1, created_at: "2026-11-06T00:00:00Z", video_watched_at: "2026-11-06T00:00:00Z", completed_at: null },
    { user_id: "a", program_id: "p-forte", track_slug: "ai-literacy", week_number: 2, created_at: "2026-11-13T00:00:00Z", video_watched_at: null, completed_at: "2026-11-14T00:00:00Z" },
    { user_id: "c", program_id: "p-forte", track_slug: "ai-literacy", week_number: 1, created_at: "2026-11-07T00:00:00Z", video_watched_at: null, completed_at: null },
  ],
  attendance: [],
  track_completions: [{ student_id: "c", track_slug: "ai-literacy", program_id: "p-forte", completed_at: "2026-11-30T12:00:00Z", certificate_id: "cert-1" }],
  track_overrides: [{ program_id: "p-forte", track_slug: "ai-literacy", name: "AI Literacy", total_weeks: 4 }],
  session_content: [1, 2, 3, 4, 5].map((w) => ({ program_id: "p-forte", track: "ai-literacy", week_number: w })),
});

describe("monthly user export", () => {
  it("refuses a program outside scope and leaks nothing", async () => {
    const ctx = build(tables(), [FORTE]);
    const out = await run(ctx, { program: "Black Girls Code", month: "2026-12" });
    expect(out.error).toMatch(/only export programs you administer/);
    expect(ctx.table).toBeNull();
  });

  it("scope narrowing leaves a Forte-only admin without BGC", () => {
    const left = narrowToGrantedAdminPrograms([FORTE, BGC], { role: "admin", isMaster: false, homeProgramId: "p-forte", grants: [] }, false);
    expect(left).toEqual([FORTE]);
  });

  it("rejects a bad month", async () => {
    const out = await run(build(tables(), [FORTE]), { month: "December" });
    expect(out.error).toMatch(/YYYY-MM/);
  });

  it("excludes test and staff accounts, names columns and file", async () => {
    const ctx = build(tables(), [FORTE]);
    const out = await run(ctx, { program: "forte", month: "2026-12" });
    expect(out.rows).toBe(3);
    expect(ctx.table?.columns).toEqual(EXPORT_COLUMNS("2026-12"));
    expect(ctx.table?.columns.at(-1)).toBe("Active in Dec");
    expect(ctx.table?.csvFile).toBe("forte-users-2026-12.csv");
    expect(ctx.table?.csvPlain).toBe(true);
    expect(ctx.table?.rows.map((r) => r[2])).toEqual(["a@x.org", "b@x.org", "c@x.org"]);
  });

  it("computes status, progress, dates and active flag", async () => {
    const ctx = build(tables(), [FORTE]);
    await run(ctx, { program: "Upskill Bahamas", month: "2026-12" });
    const [a, b, c] = ctx.table!.rows;
    expect(a[5]).toBe("In progress");
    expect(a[3]).toBe("11/5/2026");
    // 11/6 00:00 UTC is still 11/5 in Nassau.
    expect(a[4]).toBe("11/5/2026");
    expect(a[10]).toBe("Yes");
    expect(b.slice(4, 10)).toEqual(["", "Not started", 0, "", "", ""]);
    expect(b[10]).toBe("No");
    expect(c[5]).toBe("Completed");
    expect(c[6]).toBe(100);
    expect(c[8]).toBe("11/30/2026");
    expect(c[9]).toMatch(/\/certificate\/cert-1$/);
    expect(c[10]).toBe("No");
  });
});

describe("export helpers", () => {
  it("header and file names", () => {
    expect(activeHeader("2026-01")).toBe("Active in Jan");
    expect(activeHeader("2026-12")).toBe("Active in Dec");
    expect(exportFileName("forte", "2026-12")).toBe("forte-users-2026-12.csv");
  });
  it("status and progress", () => {
    expect(statusOf(true, false)).toBe("Completed");
    expect(statusOf(false, true)).toBe("In progress");
    expect(statusOf(false, false)).toBe("Not started");
    expect(progressPct(true, 0, 10)).toBe(100);
    expect(progressPct(false, 3, 10)).toBe(30);
    expect(progressPct(false, 12, 10)).toBe(100);
    expect(progressPct(false, 2, 0)).toBe(0);
  });
  it("formats dates in the program zone", () => {
    expect(fmtDate("2026-12-01T02:00:00Z", "America/Nassau")).toBe("11/30/2026");
    expect(monthOf("2026-12-01T02:00:00Z", "America/Nassau")).toBe("2026-11");
    expect(fmtDate(null, "America/Nassau")).toBe("");
  });
});
