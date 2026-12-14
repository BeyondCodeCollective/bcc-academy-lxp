"use client";

import { OverviewStat as Stat, hasPartialTotal } from "./overview-stat";
import { buttonClass } from "@/components/ui";
import { SurveyOutcomes } from "./survey-outcomes";
import { ProgramParticipants } from "./program-participants";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { MvpDashboardData } from "@/lib/mvp/types";
import { MvpFilters } from "./mvp-filters";
import { ProgramTable } from "./program-table";
import { OverviewParticipation } from "./overview-participation";
import { OverviewStaffReview } from "./overview-staff-review";
import type { MvpOverviewSnapshot } from "@/lib/mvp/overview-snapshot";
import { refreshMvpOverview } from "../overview-actions";
import { downloadMvpPageReport } from "@/lib/mvp/page-export";

// Overview consumes authorized aggregates only. Unknown values are never zero
// and course-level counts are never presented as distinct organization totals.
export function MvpOverview({ data: sourceData, initialSnapshot, navigation }: { data: MvpDashboardData; initialSnapshot: MvpOverviewSnapshot; navigation?: React.ReactNode }) {
  const router = useRouter();
  const [refreshed, setRefreshed] = useState<{
    source: MvpDashboardData; result: Awaited<ReturnType<typeof refreshMvpOverview>>;
  } | null>(null);
  const current = refreshed?.source === sourceData ? refreshed.result : null;
  const data = current?.data ?? sourceData;
  const [filters, setFilters] = useState(data.appliedFilters);
  const appliedKey = JSON.stringify(data.appliedFilters);
  const [previousAppliedKey, setPreviousAppliedKey] = useState(appliedKey);
  const snapshot = current ?? initialSnapshot;
  const [refreshing, refreshTransition] = useTransition();
  const review = current?.review ?? data;
  // Navigation resets draft controls but leaves the top-card snapshot intact.
  if (previousAppliedKey !== appliedKey) {
    setPreviousAppliedKey(appliedKey);
    setFilters(data.appliedFilters);
  }
  const [pending, transition] = useTransition();
  const [exporting, setExporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const invalidDates = Boolean(filters.startDate && filters.endDate && filters.startDate > filters.endDate);
  function refresh() {
    setError(null);
    refreshTransition(async () => {
      try {
        const result = await refreshMvpOverview(data.appliedFilters);
        setRefreshed({ source: sourceData, result });
      } catch {
        setError("Could not refresh the overview. The previous totals and review flags are still displayed.");
      }
    });
  }

  function apply() {
    if (invalidDates) return;
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value && value !== "all") query.set(key, value);
    transition(() => router.push(`/dashboard/admin/mvp?${query}`, { scroll: false }));
  }

  // Downloads use applied (not draft) filters and the existing authenticated
  // endpoint. Demographics are deliberately not included in export selections.
  async function download(format: "csv" | "pdf") {
    setExporting(format); setError(null);
    try {
      await downloadMvpPageReport("overview", format, data.appliedFilters);
    } catch { setError("The report could not be downloaded. Please try again."); }
    finally { setExporting(null); }
  }

  const [menuOpen, setMenuOpen] = useState(false);
  const stats = [
    { label: "Unique active learners", value: snapshot.summary.uniqueActiveLearners ?? null, coverage: snapshot.summary.activeCoverage },
    { label: "Unique learners started", value: snapshot.summary.uniqueLearnersStarted, coverage: snapshot.summary.coverage?.uniqueLearnersStarted },
    { label: "Learners with a course completion", value: snapshot.summary.uniqueLearnersCompleted, coverage: snapshot.summary.coverage?.uniqueLearnersCompleted },
    { label: "Program participations started", value: snapshot.summary.programParticipationsStarted, coverage: snapshot.summary.coverage?.programParticipationsStarted },
    { label: "Learner/program pairs with a completion", value: snapshot.summary.programParticipationsCompleted, coverage: snapshot.summary.coverage?.programParticipationsCompleted },
    { label: "Upcoming enrollments", value: snapshot.summary.upcomingEnrollments, coverage: snapshot.summary.coverage?.upcomingEnrollments },
  ];
  const filtersApplied = Object.entries(data.appliedFilters).some(([, value]) => value && value !== "all");
  const programName = data.appliedFilters.programId
    ? data.filterOptions.programs.find(program => program.id === data.appliedFilters.programId)?.name ?? null : null;

  return <div className="min-w-0 space-y-6 break-words" aria-busy={pending || refreshing}>
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-xs font-medium text-ink-soft">{snapshot.scopeLabel}</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">Program results</h1>
        <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-ink-soft">
          <span>Last refreshed <time dateTime={snapshot.fetchedAt}>{new Date(snapshot.fetchedAt).toLocaleString("en-US", { timeZone: "America/New_York" })} ET</time></span>
          <button type="button" onClick={refresh} disabled={pending || refreshing || exporting !== null} className="min-h-8 rounded px-2 font-medium text-primary hover:underline disabled:opacity-50">{refreshing ? "Refreshing…" : "Refresh now"}</button>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {navigation}
        <div className="relative">
        <button type="button" aria-expanded={menuOpen} aria-haspopup="true" disabled={exporting !== null || pending} onClick={() => setMenuOpen(open => !open)} className={`${buttonClass("dark")} min-h-11`}>Export</button>
        {menuOpen && <div role="menu" className="absolute right-0 z-10 mt-2 w-48 rounded-lg border border-rule bg-white p-1 shadow-lg">
          <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); download("csv"); }} className={`${buttonClass("ghost")} min-h-11 w-full justify-start`}>Export CSV</button>
          <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); download("pdf"); }} className={`${buttonClass("ghost")} min-h-11 w-full justify-start`}>PDF mini-report</button>
        </div>}
      </div>
        </div>
    </header>
    {exporting && <p role="status" className="text-sm text-ink-soft">Preparing {exporting.toUpperCase()} report…</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

    <section aria-label="Key numbers">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {stats.map(stat => <Stat key={stat.label} {...stat} />)}
      </dl>
      <p className="mt-3 text-xs text-ink-soft">
        {snapshot.portfolio} {snapshot.portfolio === 1 ? "course" : "courses"}: {snapshot.active} active, {snapshot.upcoming} starting soon, {snapshot.unknown} status unavailable.
        {hasPartialTotal(stats) && " Partial total: a figure counts only courses with sufficient evidence, so the full total is not yet known."}
      </p>
    </section>

    <OverviewStaffReview data={review.staffReview} kpiDataReview={review.kpiDataReview} />

    <details className="rounded-lg border border-rule bg-white" open={filtersApplied || undefined}>
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-4 text-sm font-medium text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
        <span>Filters{filtersApplied ? " (applied)" : ""}</span>
        <span className="text-xs font-normal text-ink-soft">Program dates: {data.appliedFilters.startDate ?? "no start limit"} to {data.appliedFilters.endDate ?? "no end limit"}</span>
      </summary>
      <div className="border-t border-rule p-4">
        <MvpFilters filters={filters} options={data.filterOptions} onChange={setFilters} disabled={pending} horizontal
          actions={<button type="button" onClick={apply} disabled={pending || invalidDates} className={`${buttonClass("primary")} min-h-11`}>Apply filters</button>} />
        {invalidDates && <p role="alert" className="mt-2 text-sm text-red-700">Start date must not follow end date.</p>}
      </div>
    </details>

    <section aria-label="Program performance"><ProgramTable programs={data.programs} heading={programName ? `${programName} courses` : "Programs and courses"} /></section>

    <div className="grid min-w-0 items-start gap-6 lg:grid-cols-2">
      <OverviewParticipation data={data.overviewParticipation} />
      <section className="panel min-w-0 p-5"><h2 className="text-lg font-semibold">Who we serve</h2><p className="mt-1 text-sm text-ink-soft">Current age and self-reported household income. Internal use only.</p>
        <div className="mt-5 grid gap-6 sm:grid-cols-2">{data.demographics?.map(group => <Distribution key={group.id} label={group.label} groups={[...group.groups, { label: "Unknown / not reported", count: group.missingCount }]} />)}</div>
        {!data.demographics?.length && <p className="mt-4 text-sm text-ink-soft">Demographic summaries unavailable.</p>}
        <div className="mt-6 border-t border-rule pt-5"><h3 className="text-sm font-medium">Reported learner locations</h3><p className="mt-1 text-xs text-ink-soft">Self-reported profile locations, not verified cities.</p>
          <div className="mt-4">{data.locations ? <Distribution label="Current learners" groups={[...data.locations.groups, { label: "Unknown / conflicting", count: data.locations.missingLocationLearners }]} /> : <p className="text-sm text-ink-soft">{data.metricDefinitions.find(item => item.key === "geographyPrivacy")?.unavailableReason ?? "Location summary unavailable."}</p>}</div></div>
      </section>
    </div>

    <details className="rounded-lg border border-rule bg-white">
      <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-medium text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">Survey outcomes by program</summary>
      <div className="border-t border-rule px-4 pb-4"><SurveyOutcomes programs={data.programs} surveyOutcomes={data.surveyOutcomes} heading="Program survey outcomes" /></div>
    </details>
    <details className="rounded-lg border border-rule bg-white">
      <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-medium text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">Participant activity</summary>
      <div className="border-t border-rule p-4"><ProgramParticipants participants={data.participants} programSelected={Boolean(data.appliedFilters.programId)} loading={pending} /></div>
    </details>
  </div>;
}

// Shared display helpers preserve zero and make chart denominators explicit.
function display(value: number | null | undefined) { return value == null || !Number.isFinite(value) ? "Unavailable" : value.toLocaleString("en-US"); }
function Distribution({ label, groups }: { label: string; groups: { label: string; count: number | null }[] }) {
  const total = groups.some(group => group.count === null) ? null : groups.reduce((sum, group) => sum + (group.count ?? 0), 0);
  return <div><h3 className="text-sm font-medium">{label}</h3><p className="mt-1 text-xs text-ink-soft">{total === null ? "Total unavailable" : `${total} learners, including unknowns`}</p>
    <ul className="mt-3 space-y-2">{groups.map(group => <li key={group.label} className="space-y-1"><div className="flex justify-between gap-3 text-xs"><span>{group.label}</span><span className="tabular-nums">{display(group.count)}</span></div>
      {total !== null && <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-black/5"><div className="h-full rounded-full bg-primary" style={{ width: `${total && group.count !== null ? group.count / total * 100 : 0}%` }} /></div>}
    </li>)}</ul></div>;
}
