import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { loadAllTrackOverrides, loadAttendanceByTrack, loadDeliveryByTrack } from "./batch-reads";

type Row = Record<string, unknown>;
// Minimal PostgREST fake: honors in(), gt(id), order(id) and limit().
function fakeDb(tables: Record<string, Row[]>, opts: { fail?: string; stallId?: boolean } = {}) {
  const calls: string[] = [];
  const db = { from(table: string) {
    calls.push(table);
    let rows = [...(tables[table] ?? [])]; let max = Infinity;
    const q: Record<string, unknown> = {
      select: () => q,
      returns: () => q,
      in: (col: string, values: unknown[]) => { rows = rows.filter(r => values.includes(r[col])); return q; },
      gt: (col: string, value: string) => { if (!opts.stallId) rows = rows.filter(r => String(r[col]) > value); return q; },
      order: () => q,
      range: (from: number, to: number) => { max = to - from + 1; return q; },
      limit: (n: number) => { max = n; return q; },
      then: (resolve: (v: unknown) => void) => resolve(opts.fail === table
        ? { data: null, error: { message: "boom" } }
        : { data: opts.stallId ? rows.slice(0, max).map(r => ({ ...r, id: "same" })) : rows.slice(0, max), error: null }),
    };
    return q;
  } };
  return { db: db as never, calls };
}

describe("batch reads", () => {
  it("reads every page across more than one cursor page and groups by track", async () => {
    const attendance = Array.from({ length: 2500 }, (_, i) => ({ id: `a${String(i).padStart(5, "0")}`, student_id: "s", track: i % 2 ? "x" : "y", program_id: "p" }));
    const { db, calls } = fakeDb({ attendance });
    const rows = await loadAttendanceByTrack(db, ["x", "y"]);
    expect(rows).toHaveLength(2500);
    expect(calls.length).toBe(4);
  });
  it("groups delivery rows by track and leaves unrequested tracks out", async () => {
    const { db } = fakeDb({ session_content: [{ id: "1", track: "x", week_number: 1 }, { id: "2", track: "z", week_number: 1 }] });
    const grouped = await loadDeliveryByTrack(db, ["x"]);
    expect([...grouped.keys()]).toEqual(["x"]);
  });
  it("throws on a failed read instead of returning zero rows", async () => {
    const { db } = fakeDb({ attendance: [{ id: "1", track: "x" }] }, { fail: "attendance" });
    await expect(loadAttendanceByTrack(db, ["x"])).rejects.toThrow();
  });
  it("throws when the cursor does not advance", async () => {
    const { db } = fakeDb({ attendance: [{ id: "1", track: "x" }, { id: "2", track: "x" }] }, { stallId: true });
    await expect(loadAttendanceByTrack(db, ["x"])).rejects.toThrow(/did not advance/);
  });
  it("refuses a full override page rather than silently truncating", async () => {
    const track_overrides = Array.from({ length: 1000 }, (_, i) => ({ id: `o${i}`, program_id: "p", track_slug: `t${i}` }));
    const { db } = fakeDb({ track_overrides });
    await expect(loadAllTrackOverrides(db)).rejects.toThrow();
  });
});
