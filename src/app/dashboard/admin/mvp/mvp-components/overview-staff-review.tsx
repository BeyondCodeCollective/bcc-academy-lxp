import type { MvpDashboardData, MvpAttentionReason } from "@/lib/mvp/types";

// Labels describe only supported evidence; missed sessions are not assumed
// consecutive, and configured progress is not a universal module threshold.
const reasonLabels: Record<MvpAttentionReason, string> = {
  missed_sessions: "with two or more confirmed missed sessions",
  missing_required_submission: "with required work missing after the grace period",
  low_assessment: "below the configured assessment threshold",
  behind_expected_progress: "below the configured progress threshold after its deadline",
};

const summaryClass = "flex min-h-11 cursor-pointer items-center justify-between gap-3 py-2 text-sm font-medium text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

// Two quiet, collapsed notes: learner check-in flags, and one data-quality
// count. Detail lives behind the summary so it never pushes the table down.
export function OverviewStaffReview({ data, kpiDataReview }: { data: MvpDashboardData["staffReview"]; kpiDataReview?: MvpDashboardData["kpiDataReview"] }) {
  const courses = data?.flaggedCourses ?? [];
  const programCount = new Set(courses.map(course => course.programId)).size;
  // Group identical gaps so fifteen courses read as two lines, not fifteen cards.
  const gaps = new Map<string, string[]>();
  for (const course of kpiDataReview?.courses ?? []) {
    const name = [course.programName, course.courseName ?? course.courseSlug].filter(Boolean).join(" · ");
    for (const reason of course.reasons) gaps.set(reason.message, [...(gaps.get(reason.message) ?? []), name]);
  }

  return <section className="divide-y divide-rule rounded-lg border border-rule bg-white px-4" aria-label="Notes for staff">
    <details>
      <summary className={summaryClass}>
        <span>{data ? courses.length ? `${courses.length} flagged ${courses.length === 1 ? "course" : "courses"} across ${programCount} ${programCount === 1 ? "program" : "programs"} need a learner check-in` : "No verified learner check-in flags" : "Learner check-in review unavailable"}</span>
        {courses.length > 0 && <span className="text-xs text-ink-soft">Show</span>}
      </summary>
      {courses.length > 0 && <ul className="space-y-3 pb-4 text-sm">
        {courses.map(course => <li key={course.id} className="min-w-0 break-words">
          <p className="font-medium text-ink">{course.programName} · {[course.cohortName, course.courseName ?? course.courseSlug].filter(Boolean).join(" · ")}</p>
          <p className="mt-1 text-ink-soft">{course.reasons.map(item => `${item.learnerCount} ${item.learnerCount === 1 ? "learner" : "learners"} ${reasonLabels[item.reason]}`).join("; ")}.{!course.evaluationComplete && " Evaluation incomplete."}</p>
        </li>)}
      </ul>}
      {data && data.incompleteCourseCount > 0 && <p className="pb-4 text-xs text-ink-soft">Evaluation incomplete for {data.incompleteCourseCount} {data.incompleteCourseCount === 1 ? "course" : "courses"}.</p>}
    </details>
    {kpiDataReview && <details>
      <summary className={summaryClass}>
        <span>{kpiDataReview.courseCount === 0 ? "No data-quality gaps in this selection" : `${kpiDataReview.courseCount} ${kpiDataReview.courseCount === 1 ? "course has" : "courses have"} data gaps, so some totals are partial`}</span>
        {kpiDataReview.courseCount > 0 && <span className="text-xs text-ink-soft">Show</span>}
      </summary>
      {kpiDataReview.courseCount > 0 && <div className="space-y-3 pb-4 text-sm">
        <p className="text-xs text-ink-soft">Calculation or evidence gaps, separate from learner check-in flags. Ongoing courses may be awaiting completion rather than needing a correction.</p>
        <ul className="space-y-3">
          {[...gaps].map(([message, names]) => <li key={message} className="break-words">
            <p className="text-ink">{message} <span className="text-ink-soft">({names.length})</span></p>
            <p className="mt-1 text-xs text-ink-soft">{names.join(", ")}</p>
          </li>)}
        </ul>
      </div>}
    </details>}
  </section>;
}
