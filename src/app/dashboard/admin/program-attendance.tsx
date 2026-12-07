"use client";

// Program-altitude Attendance: one row per running course — enrolled, average
// turnout, who needs a check-in — each linking INTO that course's own
// analytics. The program tab compares courses; the numbers themselves live in
// the course (course-first hierarchy). Marking attendance happens inside the
// course too (Students → Attendance).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  type AttendanceRecord,
  type StudentRow,
  type TrackLike,
  expectedSessionsFor,
  summarizeAllStudents,
  weeklyAttendanceRates,
} from "@/lib/attendance/compute";
import { trackHasStarted } from "@/lib/utils";
import { SectionHeadline } from "@/components/stats/section-headline";
import { StatusChip } from "@/components/stats/status";
import { DataTable, Num, buttonClass, fieldInput } from "@/components/ui";
import { listAttendanceRoster } from "./actions-students";

type Props = {
  programSlug: string;
  /** Ids and roles only; names for the rows on screen load from the server. */
  students: StudentRow[];
  tracks: TrackLike[];
  enrollments: { student_id: string; track_slug: string }[];
};

export function ProgramAttendanceOverview({ programSlug, students, tracks, enrollments }: Props) {
  const startedTracks = useMemo(() => tracks.filter((t) => trackHasStarted(t)), [tracks]);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        if (startedTracks.length === 0) return;
        const results = await Promise.all(
          startedTracks.map((t) =>
            fetch(`/api/attendance?track=${encodeURIComponent(t.slug)}`)
              .then((r) => (r.ok ? r.json() : { records: [] }))
              .catch(() => ({ records: [] })),
          ),
        );
        if (live) {
          setRecords(results.flatMap((r: { records?: AttendanceRecord[] }) => r.records ?? []));
        }
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [startedTracks]);

  const enrolledByStudent = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const e of enrollments) {
      const set = m.get(e.student_id) ?? new Set<string>();
      set.add(e.track_slug);
      m.set(e.student_id, set);
    }
    return m;
  }, [enrollments]);

  const rows = useMemo(
    () => {
      // Same honesty rule as the matrix below: a course with no recorded
      // attendance shows nothing rather than a 0% that means "unrecorded"
      // (Google Meet-era cohorts). First real check-in brings it back.
      const trackHasRecords = new Set(records.map((r) => r.track));
      return startedTracks
        .filter((t) => trackHasRecords.has(t.slug))
        .map((track) => {
        const trackStudents = students.filter((s) =>
          enrolledByStudent.get(s.id)?.has(track.slug),
        );
        const rates = weeklyAttendanceRates(track, trackStudents, records);
        const avg =
          rates.length > 0
            ? Math.round(rates.reduce((a, b) => a + b, 0) / rates.length)
            : null;
        const atRisk = summarizeAllStudents(
          trackStudents,
          [track],
          records,
          undefined,
          enrolledByStudent,
        ).filter((s) => s.status !== "on-track").length;
        return { track, students: trackStudents.length, avg, atRisk };
      });
    },
    [startedTracks, students, records, enrolledByStudent],
  );

  const overallAvg = (() => {
    const withData = rows.filter((r) => r.avg !== null);
    if (withData.length === 0) return null;
    return Math.round(
      withData.reduce((a, r) => a + (r.avg as number), 0) / withData.length,
    );
  })();

  if (loading) return null;

  if (startedTracks.length === 0) {
    return (
      <div className="panel p-6 text-center">
        <p className="mx-auto max-w-[40ch] text-sm text-ink-soft">
          No attendance to show yet. This will fill in once a course starts.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionHeadline
        eyebrow="Attendance"
        headline={
          overallAvg !== null
            ? `${overallAvg}% average turnout across ${rows.length} running course${rows.length === 1 ? "" : "s"}`
            : "Who's showing up"
        }
        sub="Open a course for its week-by-week turnout and to mark check-ins."
      />
      <DataTable
        columns={[
          "Course",
          { label: "Students", align: "right" },
          { label: "Avg attendance", align: "right" },
          { label: "Need a check-in", align: "right" },
        ]}
      >
        {rows.map(({ track, students: count, avg, atRisk }) => {
          // Every number here is a question with an answer one click away.
          // Leaving them as dead text makes the reader export a CSV to find
          // out who the 9 are.
          const base = `/dashboard/admin?tab=${encodeURIComponent(track.slug)}`;
          const roster = `${base}&view=students`;
          const attendance = `${base}&view=students&sub=attendance`;
          return (
          <tr key={track.slug} className="transition-colors hover:bg-paper-tint-soft">
            <td className="px-4 py-3">
              <Link
                href={`${base}&view=analytics`}
                className="text-sm font-medium text-ink underline-offset-2 hover:text-primary hover:underline"
              >
                {track.name}
              </Link>
            </td>
            <td className="px-4 py-3 text-right">
              <Link href={roster} className="inline-block underline-offset-2 hover:text-primary hover:underline" title={`Open the ${track.name} roster`}>
                <Num value={count} />
              </Link>
            </td>
            <td className="px-4 py-3 text-right tabular-nums text-ink">
              <Link href={attendance} className="inline-block underline-offset-2 hover:text-primary hover:underline" title="Week-by-week turnout and check-ins">
                {avg !== null ? `${avg}%` : "—"}
              </Link>
            </td>
            <td className="px-4 py-3 text-right">
              <Link href={attendance} className="inline-block" title={atRisk > 0 ? `${atRisk} learner${atRisk === 1 ? "" : "s"} to follow up with` : "Nobody needs a check-in"}>
                {atRisk > 0 ? (
                  <StatusChip tone={atRisk >= Math.max(2, Math.ceil(count / 2)) ? "danger" : "warning"}>
                    {atRisk}
                  </StatusChip>
                ) : (
                  <Num value={0} />
                )}
              </Link>
            </td>
          </tr>
          );
        })}
      </DataTable>

      <AllSessionsMatrix
        programSlug={programSlug}
        tracks={startedTracks}
        students={students}
        records={records}
        enrolledByStudent={enrolledByStudent}
      />
    </div>
  );
}

/**
 * Every learner × every held session — the "is everyone looped in" grid.
 * One grid per course, listing only that course's enrolled learners.
 * ✓ = attended; · = absent. Totals close the loop both ways.
 */
function AllSessionsMatrix({
  programSlug,
  tracks,
  students,
  records,
  enrolledByStudent,
}: {
  programSlug: string;
  tracks: TrackLike[];
  students: StudentRow[];
  records: AttendanceRecord[];
  enrolledByStudent: Map<string, Set<string>>;
}) {
  const attended = useMemo(() => {
    const s = new Set<string>();
    for (const r of records) s.add(`${r.student_id}|${r.track}|${r.week_number}|${r.session_number}`);
    return s;
  }, [records]);

  const groups = useMemo(() => {
    // Courses with ZERO recorded attendance are omitted, not shown as 0% —
    // cohorts that ran off-platform (Google Meet era) have no records, and an
    // all-dot grid is a claim nobody attended, which isn't what happened.
    // Entering historical records later makes a course reappear on its own.
    const trackHasRecords = new Set(records.map((r) => r.track));
    return tracks
      .filter((t) => trackHasRecords.has(t.slug))
      .map((track) => ({ track, sessions: expectedSessionsFor(track) }))
      .filter((g) => g.sessions.length > 0)
      // Newest cohort first — the running class is the one being checked.
      .sort((a, b) => b.track.startDate.localeCompare(a.track.startDate));
  }, [tracks, records]);

  // One course at a time behind a picker — stacking every grid reads as
  // clutter at program altitude. Defaults to the newest cohort (groups are
  // sorted newest first), which is the one being checked.
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const selected =
    groups.find((g) => g.track.slug === selectedSlug) ?? groups[0] ?? null;

  // Everyone enrolled in the selected course (ids only). Turnout counts use
  // all of them; names are fetched for the rows on screen below.
  const selectedIds = selected
    ? students.filter((st) => enrolledByStudent.get(st.id)?.has(selected.track.slug)).map((st) => st.id)
    : [];
  const roster = useRosterPage(programSlug, selected?.track.slug ?? null, selectedIds.length);

  if (!selected || selectedIds.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionHeadline
          eyebrow="All sessions"
          headline="Every learner, every session held"
          sub="✓ attended · missed. Only this course's enrolled learners are listed."
        />
        {groups.length > 1 && (
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            Course
            <select
              value={selected.track.slug}
              onChange={(e) => setSelectedSlug(e.target.value)}
              className={`${fieldInput} w-auto`}
            >
              {groups.map((g) => (
                <option key={g.track.slug} value={g.track.slug}>
                  {g.track.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          type="search"
          value={roster.q}
          onChange={(e) => roster.setQ(e.target.value)}
          placeholder="Search by name or email"
          aria-label="Search learners"
          className={`${fieldInput} w-full sm:w-64`}
        />
        <p className="text-xs text-ink-soft">
          {roster.rows.length} of {roster.total} learner{roster.total === 1 ? "" : "s"}
        </p>
      </div>
      <MatrixTable
        groups={[selected]}
        learners={roster.rows}
        turnoutIds={selectedIds}
        attended={attended}
        enrolledByStudent={enrolledByStudent}
      />
      {roster.rows.length < roster.total && (
        <button
          type="button"
          onClick={roster.showMore}
          disabled={roster.loading}
          className={buttonClass("secondary")}
        >
          {roster.loading ? "Loading" : "Show more"}
        </button>
      )}
    </div>
  );
}

/**
 * Names for one course's grid, a page at a time and searchable. The browser
 * holds ids for the whole course (counts need them) but only fetches names for
 * the rows it shows.
 */
function useRosterPage(programSlug: string, track: string | null, enrolled: number) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<StudentRow[]>([]);
  const [total, setTotal] = useState(enrolled);
  const [loading, setLoading] = useState(false);
  const request = useRef(0);

  const load = useCallback(
    async (offset: number, query: string) => {
      if (!track) return;
      const id = ++request.current;
      setLoading(true);
      try {
        const page = await listAttendanceRoster(programSlug, track, { q: query, offset });
        if (id !== request.current) return;
        setRows((prev) => (offset === 0 ? page.rows : [...prev, ...page.rows]));
        setTotal(page.total);
      } catch (err) {
        console.error("Failed to load attendance roster:", err);
      }
      if (id === request.current) setLoading(false);
    },
    [programSlug, track],
  );

  // New course or new search starts over; typing waits a beat.
  useEffect(() => {
    const t = setTimeout(() => void load(0, q), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  return { q, setQ, rows, total, loading, showMore: () => void load(rows.length, q) };
}

function MatrixTable({
  groups,
  learners,
  turnoutIds,
  attended,
  enrolledByStudent,
}: {
  groups: { track: TrackLike; sessions: ReturnType<typeof expectedSessionsFor> }[];
  learners: StudentRow[];
  /** Everyone enrolled, for the turnout row (rows on screen are only a page). */
  turnoutIds: string[];
  attended: Set<string>;
  enrolledByStudent: Map<string, Set<string>>;
}) {
  // Click Learner / Total to sort. Total defaults descending — "who completed
  // the program" is the question this grid answers at cohort end.
  const [sort, setSort] = useState<{ key: "name" | "total"; dir: 1 | -1 }>({
    key: "name",
    dir: 1,
  });
  const sortedLearners = useMemo(() => {
    const displayName = (st: StudentRow) =>
      `${st.first_name ?? ""} ${st.last_name ?? ""}`.trim() || st.email;
    const totalFor = (st: StudentRow) => {
      let att = 0;
      for (const { track, sessions } of groups) {
        if (!enrolledByStudent.get(st.id)?.has(track.slug)) continue;
        for (const sess of sessions) {
          if (attended.has(`${st.id}|${track.slug}|${sess.week}|${sess.session}`)) att += 1;
        }
      }
      return att;
    };
    return [...learners].sort((a, b) =>
      sort.key === "name"
        ? sort.dir * displayName(a).localeCompare(displayName(b))
        : sort.dir * (totalFor(a) - totalFor(b)) ||
          displayName(a).localeCompare(displayName(b)),
    );
  }, [learners, groups, attended, enrolledByStudent, sort]);
  const toggle = (key: "name" | "total") =>
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 1 ? -1 : 1 }
        : { key, dir: key === "total" ? -1 : 1 },
    );
  const arrow = (key: "name" | "total") =>
    sort.key === key ? (sort.dir === 1 ? " ↑" : " ↓") : "";

  return (
    <div className="panel overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-white px-4 py-2 text-left font-semibold text-ink">
                <button
                  onClick={() => toggle("name")}
                  className="font-semibold underline-offset-2 hover:underline"
                  title="Sort by name"
                >
                  Learner{arrow("name")}
                </button>
              </th>
              {groups.map(({ track, sessions }) => (
                <th
                  key={track.slug}
                  colSpan={sessions.length}
                  className="border-l border-rule px-2 py-2 text-center font-semibold text-ink"
                >
                  {track.shortName || track.name}
                </th>
              ))}
              <th className="border-l border-rule px-3 py-2 text-right font-semibold text-ink">
                <button
                  onClick={() => toggle("total")}
                  className="font-semibold underline-offset-2 hover:underline"
                  title="Sort by sessions attended"
                >
                  Total{arrow("total")}
                </button>
              </th>
            </tr>
            <tr className="text-ink-faint">
              <th className="sticky left-0 z-10 bg-white px-4 py-1" />
              {groups.map(({ track, sessions }) =>
                sessions.map((sess, i) => (
                  <th
                    key={`${track.slug}-${sess.week}-${sess.session}`}
                    className={`px-1.5 py-1 text-center font-normal tabular-nums ${i === 0 ? "border-l border-rule" : ""}`}
                    title={`${track.shortName || track.name} · ${track.unitLabel ?? "Week"} ${sess.week}${sess.session > 1 ? ` · session ${sess.session}` : ""}`}
                  >
                    {sess.week}
                    {sess.session > 1 ? `.${sess.session}` : ""}
                  </th>
                )),
              )}
              <th className="border-l border-rule" />
            </tr>
          </thead>
          <tbody>
            {sortedLearners.map((st) => {
              let att = 0;
              let exp = 0;
              return (
                <tr key={st.id} className="border-t border-rule-soft">
                  <td className="sticky left-0 z-10 whitespace-nowrap bg-white px-4 py-1.5 font-medium text-ink">
                    {`${st.first_name ?? ""} ${st.last_name ?? ""}`.trim() || st.email}
                  </td>
                  {groups.map(({ track, sessions }) => {
                    const enrolled = enrolledByStudent.get(st.id)?.has(track.slug) ?? false;
                    return sessions.map((sess, i) => {
                      const went =
                        enrolled && attended.has(`${st.id}|${track.slug}|${sess.week}|${sess.session}`);
                      if (enrolled) {
                        exp += 1;
                        if (went) att += 1;
                      }
                      return (
                        <td
                          key={`${track.slug}-${sess.week}-${sess.session}`}
                          className={`px-1.5 py-1.5 text-center ${i === 0 ? "border-l border-rule" : ""} ${
                            !enrolled ? "text-ink-faint/50" : went ? "text-green-700" : "text-ink-faint"
                          }`}
                        >
                          {!enrolled ? "—" : went ? "✓" : "·"}
                        </td>
                      );
                    });
                  })}
                  <td className="border-l border-rule px-3 py-1.5 text-right tabular-nums text-ink">
                    {exp > 0 ? `${att}/${exp}` : "—"}
                  </td>
                </tr>
              );
            })}
            {/* Per-session turnout */}
            <tr className="border-t border-rule bg-paper-tint-soft text-ink-soft">
              <td className="sticky left-0 z-10 bg-paper-tint-soft px-4 py-1.5 font-semibold">
                Turnout
              </td>
              {groups.map(({ track, sessions }) =>
                sessions.map((sess, i) => {
                  const enrolledCount = turnoutIds.filter((id) =>
                    enrolledByStudent.get(id)?.has(track.slug),
                  ).length;
                  const went = turnoutIds.filter(
                    (id) =>
                      enrolledByStudent.get(id)?.has(track.slug) &&
                      attended.has(`${id}|${track.slug}|${sess.week}|${sess.session}`),
                  ).length;
                  return (
                    <td
                      key={`${track.slug}-${sess.week}-${sess.session}`}
                      className={`px-1.5 py-1.5 text-center tabular-nums ${i === 0 ? "border-l border-rule" : ""}`}
                      title={`${went} of ${enrolledCount} attended`}
                    >
                      {enrolledCount > 0 ? Math.round((went / enrolledCount) * 100) + "%" : "—"}
                    </td>
                  );
                }),
              )}
              <td className="border-l border-rule" />
            </tr>
          </tbody>
        </table>
    </div>
  );
}
