"use client";

import { Fragment, useId, useState } from "react";
import type { MvpProgramRow } from "@/lib/mvp/types";

type ProgramTableProps = { heading?: string; programs: MvpProgramRow[]; defaultOpen?: boolean };

type SortKey = "programName" | "totalParticipants" | "started" | "completed" | "attendanceRate" | "completionRate";

const STATUS_LABELS: Record<MvpProgramRow["status"], string> = {
  starting_soon: "Starting soon", active: "Active", completed: "Completed", unknown: "Status not available",
};

const PREVIEW_ROWS = 6;

const COLUMNS: Array<{ key: SortKey; label: string; numeric?: boolean }> = [
  { key: "programName", label: "Program / course" },
  { key: "totalParticipants", label: "Participants", numeric: true },
  { key: "started", label: "Started", numeric: true },
  { key: "completed", label: "Completed", numeric: true },
  { key: "attendanceRate", label: "Attendance", numeric: true },
  { key: "completionRate", label: "Completion", numeric: true },
];

// One row per course. Everything beyond the six headline columns opens under
// the row, so the page stays short while no figure is removed.
export function ProgramTable({ programs, heading = "Programs and courses", defaultOpen = false }: ProgramTableProps) {
  const id = useId();
  const [sortKey, setSortKey] = useState<SortKey>("programName");
  const [direction, setDirection] = useState<"asc" | "desc">("asc");
  const [showAll, setShowAll] = useState(defaultOpen);
  const [open, setOpen] = useState<Set<string>>(() => new Set(defaultOpen ? programs.map(program => program.id) : []));

  const sorted = [...programs].sort((a, b) => {
    const first = a[sortKey] ?? null;
    const second = b[sortKey] ?? null;
    if (first === null && second === null) return 0;
    if (first === null) return 1;
    if (second === null) return -1;
    const comparison = typeof first === "number" && typeof second === "number" ? first - second
      : String(first).localeCompare(String(second), "en", { numeric: true, sensitivity: "base" });
    return direction === "asc" ? comparison : -comparison;
  });

  const visible = showAll ? sorted : sorted.slice(0, PREVIEW_ROWS);

  function changeSort(key: SortKey) {
    if (key === sortKey) { setDirection(current => current === "asc" ? "desc" : "asc"); return; }
    setSortKey(key); setDirection("asc");
  }
  function toggle(rowId: string) {
    setOpen(current => { const next = new Set(current); if (!next.delete(rowId)) next.add(rowId); return next; });
  }

  return <section aria-labelledby={`${id}-heading`} className="min-w-0">
    <h2 id={`${id}-heading`} className="text-lg font-semibold text-ink">{heading}</h2>
    <div role="region" aria-labelledby={`${id}-heading`} tabIndex={0}
      className="mt-3 overflow-x-auto rounded-lg border border-rule bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">Participation, attendance and completion for each course in the applied filters. Select the Details button on a row for dates, status and check-in counts.</caption>
        <thead className="border-b border-rule bg-paper-tint text-xs text-ink-soft">
          <tr>
            {COLUMNS.map(column => <th key={column.key} scope="col"
              aria-sort={sortKey === column.key ? direction === "asc" ? "ascending" : "descending" : undefined}
              className={`px-3 py-2 font-medium ${column.numeric ? "text-right" : "text-left"}`}>
              <button type="button" onClick={() => changeSort(column.key)} className="inline-flex min-h-8 items-center gap-1 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                {column.label}<span aria-hidden="true">{sortKey === column.key ? direction === "asc" ? "↑" : "↓" : ""}</span>
              </button>
            </th>)}
            <th scope="col" className="px-3 py-2"><span className="sr-only">Details</span></th>
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 ? <tr><td colSpan={COLUMNS.length + 1} className="px-4 py-8 text-center text-ink-soft">No program offerings match the applied filters.</td></tr>
            : visible.map(program => {
              const expanded = open.has(program.id);
              const label = [program.programName, program.courseName, program.cohortName].filter(Boolean).join(", ");
              return <Fragment key={program.id}>
                <tr className="border-b border-rule last:border-b-0">
                  <th scope="row" className="min-w-48 px-3 py-2 text-left font-normal">
                    <p className="font-medium text-ink">{program.programName}</p>
                    {(program.courseName || program.cohortName) && <p className="mt-0.5 text-xs text-ink-soft">{[program.courseName, program.cohortName].filter(Boolean).join(" · ")}</p>}
                  </th>
                  <Cell value={program.totalParticipants} />
                  <Cell value={program.started} />
                  <Cell value={program.completed} />
                  <Cell value={program.attendanceRate} percentage />
                  <Cell value={program.completionRate} percentage />
                  <td className="px-3 py-1 text-right">
                    <button type="button" aria-expanded={expanded} aria-controls={`${id}-${program.id}`} aria-label={`${expanded ? "Hide" : "Show"} details for ${label}`}
                      onClick={() => toggle(program.id)}
                      className="min-h-11 rounded-lg px-3 text-sm font-medium text-ink-soft hover:bg-paper-tint hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                      {expanded ? "Hide" : "Details"}
                    </button>
                  </td>
                </tr>
                {expanded && <tr id={`${id}-${program.id}`} className="border-b border-rule bg-paper-tint last:border-b-0">
                  <td colSpan={COLUMNS.length + 1} className="px-3 py-4">
                    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                      <Detail label="Status">{STATUS_LABELS[program.status]}</Detail>
                      <Detail label="Dates">{program.startDate ?? "Not set"} to {program.endDate ?? "Not set"}</Detail>
                      <Detail label="Meets 80% attendance">{program.attendanceQualified ?? "Not available"}</Detail>
                      <Detail label="Active learners">{program.active === null ? <>Not evaluated<span className="mt-0.5 block text-xs text-ink-soft">{program.activeUnavailableReason ?? "Active-learner requirements or supporting evidence are unavailable."}</span></> : program.active}</Detail>
                      <Detail label="Needs check-in">{program.learnersNeedingCheckIn ?? "Not available"}</Detail>
                      {program.attendanceReviewNote && <Detail label="Attendance review">{program.attendanceReviewNote}</Detail>}
                    </dl>
                    {program.linkedCohorts?.length ? <div className="mt-4 text-xs text-ink-soft">
                      <p className="font-medium text-ink">Linked cohorts ({program.linkedCohorts.length}). Metrics remain course-level.</p>
                      <ul className="mt-1 space-y-1">{program.linkedCohorts.map(cohort => <li key={cohort.id}>{cohort.name}: {cohort.startDate ?? "Not set"} to {cohort.endDate ?? "Not set"}</li>)}</ul>
                    </div> : null}
                  </td>
                </tr>}
              </Fragment>;
            })}
        </tbody>
      </table>
    </div>
    {sorted.length > PREVIEW_ROWS && <button type="button" aria-expanded={showAll} onClick={() => setShowAll(value => !value)}
      className="mt-2 min-h-11 rounded-lg px-3 text-sm font-medium text-primary hover:bg-paper-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
      {showAll ? "Show fewer courses" : `Show all ${sorted.length} courses`}
    </button>}
  </section>;
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt className="text-xs text-ink-soft">{label}</dt><dd className="mt-0.5 tabular-nums text-ink">{children}</dd></div>;
}

// Percentages use the shared 0-100 convention. Zero stays visible, while an
// unavailable measurement gets an accessible label.
function Cell({ value, percentage = false, note }: { value: number | null; percentage?: boolean; note?: string | null }) {
  return <td className="px-3 py-2 text-right tabular-nums text-ink">
    {value === null ? <span aria-label="Not available">-</span>
      : <>{new Intl.NumberFormat("en-US", { maximumFractionDigits: percentage ? 1 : 0 }).format(value)}{percentage ? "%" : ""}</>}
    {note && <span className="mt-0.5 block text-xs font-normal text-ink-soft">{note}</span>}
  </td>;
}
