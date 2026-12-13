"use client";

import { Fragment, useEffect, useMemo, useState, useTransition } from "react";
import type { EngagementAnalytics, EngagementLearner, EngagementTrends } from "./actions-analytics";
import { getEngagementTrends, getLearnerExportExtras, logLearnerReveal } from "./actions-analytics";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LearnerMaterials, WeekGrid } from "./week-grid";
import { StatCard, type StatTrend } from "@/components/stats/stat-card";
import { METRIC_DEFS } from "@/lib/analytics/metric-defs";
import { RANGE_LABELS, type RangePreset, type Delta } from "@/lib/analytics/period";
import { buttonClass, DataTable, microLabel, Num, PersonCell } from "@/components/ui";
import { formatShortDate } from "@/lib/utils";
import { downloadCsv, fileSlug } from "@/lib/csv";

// Turn a period-over-period Delta into a StatCard trend chip. No chip when the
// prior window was zero — an "∞%" jump is noise, not signal, so we stay silent
// rather than fabricate a number. Up is good for every metric here (more
// activity is better).
function trendFor(d: Delta): StatTrend | undefined {
  if (d.pct === null) return undefined;
  return {
    dir: d.dir,
    text: `${Math.abs(d.pct)}%`,
    good: d.dir === "up",
    vs: d.prev.toLocaleString(),
  };
}

// Compare-to-previous headline row. Self-contained: owns the range preset and
// refetches period-compared metrics from the server action when it changes.
// Only event-timestamped metrics live here (see period.ts) — current-state
// counts stay in the funnel below, deltas would be dishonest.
function TrendsRow() {
  const [preset, setPreset] = useState<RangePreset>("90d");
  const [trends, setTrends] = useState<EngagementTrends | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let live = true;
    startTransition(async () => {
      const t = await getEngagementTrends(preset);
      if (live) setTrends(t);
    });
    return () => {
      live = false;
    };
  }, [preset]);

  // "Lessons watched" is intentionally omitted — we run live sessions, not
  // pre-recorded video, so a watched-lesson count is always ~0 and misleading.
  // Each headline number opens the surface that lists the people behind it.
  const cards: {
    key: keyof typeof METRIC_DEFS;
    label: string;
    d: Delta | null;
    href: string;
  }[] = [
    { key: "activeMembers", label: trends?.activeApproximate ? "Active learners (about)" : "Active learners", d: trends?.activeLearners ?? null, href: "/dashboard/admin?tab=students" },
    { key: "sessionsAttended", label: "Sessions attended", d: trends?.attended ?? null, href: "/dashboard/admin?tab=attendance" },
    { key: "workSubmitted", label: "Work submitted", d: trends?.submitted ?? null, href: "/dashboard/admin?tab=student-work" },
  ];

  return (
    <section className="space-y-3">
      {/* Range is a FILTER, not navigation — a select, so it can't read as a
         third row of tabs under the top tabs and the Analytics pills. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <select
          value={preset}
          onChange={(e) => setPreset(e.target.value as RangePreset)}
          aria-label="Date range"
          className="rounded-lg border border-rule bg-white px-2.5 py-1.5 text-sm font-medium text-ink focus:border-ink-faint"
        >
          {(Object.keys(RANGE_LABELS) as RangePreset[]).map((p) => (
            <option key={p} value={p}>{RANGE_LABELS[p]}</option>
          ))}
        </select>
        {trends && (
          <span className="text-xs text-ink-faint">
            {trends.periodLabel} · vs previous period
          </span>
        )}
      </div>
      <div className={`grid grid-cols-1 gap-3 transition-opacity sm:grid-cols-3 ${pending ? "opacity-50" : ""}`}>
        {cards.map((c, i) => (
          <StatCard
            key={i}
            value={c.d ? c.d.value.toLocaleString() : "—"}
            label={c.label}
            info={METRIC_DEFS[c.key]}
            trend={c.d ? trendFor(c.d) : undefined}
            href={c.href}
          />
        ))}
      </div>
    </section>
  );
}

// Program-level engagement: the activation funnel + a per-learner activity
// table. Scoped server-side to the current program, so it reflects the program
// switcher (Forte shows Upskill, Catalyst shows Catalyst, etc.).
export function AnalyticsDashboard({
  data,
  course,
}: {
  data: EngagementAnalytics;
  /** Shared Analytics scope — pre-select this course's track. */
  course?: string;
}) {
  const { funnel, learners, trackOptions } = data;
  // Name/email filter — the table runs to hundreds of rows (175+ at Upskill
  // scale), so an unfiltered wall is unusable. Match is case-insensitive across
  // both name and email.
  const [query, setQuery] = useState("");
  // Names and emails stay collapsed until an admin asks; the reveal is logged.
  const [revealed, setRevealed] = useState(false);
  // Track filter — "" = all tracks. A program-scoped export silently blends
  // every track together, so "export Security+ zips" came back partial with no
  // signal why. Scoping the table AND the CSV to one track fixes that at source.
  // The shared Analytics scope (top-right) is the ONE course filter — no
  // second "All tracks" dropdown in the toolbar.
  // The server resolves the scope (it also defaults a one-course program to
  // that course), so read its answer rather than the raw ?course= param.
  const track = data.activeCourse ?? course ?? "";
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const visibleCourses = trackOptions.filter((t) => !t.hidden);
  const pickCourse = (slug: string) => {
    const next = new URLSearchParams(searchParams.toString());
    if (slug) next.set("course", slug);
    else next.delete("course");
    router.push(`${pathname}?${next.toString()}`, { scroll: false });
  };
  // Which learner's survey list is expanded (by email). Lets the Surveys count
  // drill through to "which surveys did they take?" inline.
  const [openSurveys, setOpenSurveys] = useState<string | null>(null);
  // Same drill-through for "Content opened": which materials, week by week.
  // Needs one course picked, since the material list is per course.
  const [openContent, setOpenContent] = useState<string | null>(null);
  const contentGrid = track ? data.weekGrid : null;
  // Slug → display name for the Course column and course-name filtering.
  const trackNames = useMemo(
    () => new Map(trackOptions.map((t) => [t.slug, t.name])),
    [trackOptions],
  );
  // Hidden courses keep counting in the activity numbers but are never NAMED —
  // an admin who hid a course reads its name here as a bug.
  const hiddenSlugs = useMemo(
    () => new Set(trackOptions.filter((t) => t.hidden).map((t) => t.slug)),
    [trackOptions],
  );
  const coursesOf = (l: EngagementLearner) =>
    l.tracks
      .filter((slug) => !hiddenSlugs.has(slug))
      .map((slug) => trackNames.get(slug) ?? slug);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return learners.filter((l) => {
      if (track && !l.tracks.includes(track)) return false;
      if (
        q &&
        !(
          l.name.toLowerCase().includes(q) ||
          l.email.toLowerCase().includes(q) ||
          l.tracks.some(
            (slug) =>
              !hiddenSlugs.has(slug) &&
              (trackNames.get(slug) ?? slug).toLowerCase().includes(q),
          )
        )
      )
        return false;
      return true;
    });
  }, [learners, query, track, trackNames, hiddenSlugs]);
  const trackName = trackOptions.find((t) => t.slug === track)?.name ?? null;
  const isFiltered = query.trim() !== "" || track !== "";
  // When a track is selected, show that track's activity, not the learner's
  // program-wide totals — otherwise a Security+ view counts their MASS/hangout
  // sessions too and over-reports the track.
  // A count column that is all zeros across the whole roster reads as broken
  // (live-session programs record no videos) — hide it instead of muting it.
  const showContent = learners.some((l) => l.contentOpened > 0);
  const showAttended = learners.some((l) => l.attended > 0);
  const showSubmitted = learners.some((l) => l.submitted > 0);
  // Course column only at all-courses altitude — with a course scope selected
  // it would print the same name on every row.
  const showCourse = !track;
  const totalCols =
    4 +
    [showCourse, showContent, showAttended, showSubmitted].filter(Boolean).length;
  const countsFor = (l: EngagementLearner) =>
    track
      ? l.byTrack[track] ?? { contentOpened: 0, attended: 0, submitted: 0 }
      : { contentOpened: l.contentOpened, attended: l.attended, submitted: l.submitted };
  // Step-wise funnel: each stage is a % of the PRIOR stage, not all against
  // "invited". Reading Engaged as "% of invited" put 13 next to 76% right beside
  // a "36" account count — three numbers that don't reconcile. As a funnel it's
  // honest: Created = % of invited, Engaged = % of those who created an account.
  // null when the base is 0 ("% of 0" is meaningless, e.g. cohorts added directly
  // rather than via an allowlist) — and ALSO null when a stage exceeds its base:
  // "invited" is allowlist-only, so a cohort added directly reads 6 invited →
  // 23 created, and a capped "100%" there is a lie, not a rate. Show nothing
  // until the allowlist backfill in docs/analytics-plan.md lands (audit F12).
  const pctOf = (v: number, base: number): number | null =>
    base > 0 && v <= base ? Math.round((v / base) * 100) : null;

  const activatedPct = pctOf(funnel.activated, funnel.invited);
  const engagedPct = pctOf(funnel.engaged, funnel.activated);

  return (
    <div className="space-y-8">
      <TrendsRow />
      {/* Activation funnel — one quiet line. A second row of hero cards made
         the page read as six competing headlines. */}
      <section className="panel flex flex-wrap items-baseline gap-x-2.5 gap-y-1 px-4 py-3 text-sm">
        <FunnelStep value={funnel.invited} label="invited" />
        <span aria-hidden className="text-ink-faint">→</span>
        <FunnelStep
          value={funnel.activated}
          label="created account"
          pct={activatedPct === null ? undefined : `${activatedPct}% of invited`}
        />
        <span aria-hidden className="text-ink-faint">→</span>
        <FunnelStep
          value={funnel.engaged}
          label="engaged"
          pct={engagedPct === null ? undefined : `${engagedPct}% of accounts`}
        />
      </section>

      {track && data.weekGrid && <WeekGrid grid={data.weekGrid} learners={learners} track={track} />}

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className={microLabel}>
            Per-learner activity ({isFiltered ? `${filtered.length} of ${learners.length}` : learners.length})
          </h2>
          {!revealed ? (
            <button
              type="button"
              onClick={() => {
                setRevealed(true);
                void logLearnerReveal(learners.length).catch(() => {});
              }}
              className={buttonClass("secondary", "sm")}
            >
              Show learners
            </button>
          ) : (
          <div className="flex flex-wrap items-center gap-2">
            {visibleCourses.length > 1 && (
              <select
                value={track}
                onChange={(e) => pickCourse(e.target.value)}
                aria-label="Course"
                className="rounded-lg border border-rule bg-white px-2.5 py-1.5 text-sm text-ink focus:border-ink-faint"
              >
                <option value="">All courses</option>
                {visibleCourses.map((t) => (
                  <option key={t.slug} value={t.slug}>{t.name}</option>
                ))}
              </select>
            )}
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by name, email, or course…"
              className="w-48 rounded-lg border border-rule bg-white px-2.5 py-1.5 text-sm text-ink placeholder:text-ink-faint focus:border-ink-faint sm:w-64"
            />
            <button
              type="button"
              onClick={() => void downloadEngagementCsv(filtered, data.programName, track, trackName, trackNames, hiddenSlugs)}
              disabled={filtered.length === 0}
              className={buttonClass("secondary", "sm")}
            >
              Export CSV · {filtered.length}
            </button>
          </div>
          )}
        </div>
        {revealed && (
        <DataTable
          columns={[
            "Learner",
            ...(showCourse ? ["Course"] : []),
            "Signed up",
            "Last active",
            ...(showContent ? [{ label: "Content opened", align: "center" as const }] : []),
            ...(showAttended ? [{ label: "Attended", align: "center" as const }] : []),
            ...(showSubmitted ? [{ label: "Submitted", align: "center" as const }] : []),
            { label: "Surveys", align: "center" },
          ]}
        >
          {filtered.map((l) => {
            const open = openSurveys === l.email;
            const contentOpen = !!contentGrid && openContent === l.email;
            const c = countsFor(l);
            return (
            <Fragment key={l.email}>
            <tr>
              <td className="px-4 py-2.5">
                <PersonCell name={l.name || null} email={l.email} />
              </td>
              {showCourse && (
                <td className="max-w-[16rem] px-4 py-2.5 text-xs text-ink-soft">
                  {coursesOf(l).join(", ") || "—"}
                </td>
              )}
              <td className="px-4 py-2.5 text-ink-soft">{formatShortDate(l.signedUp)}</td>
              <td className="px-4 py-2.5 text-ink-soft">{formatShortDate(l.lastActive)}</td>
              {showContent && (
                <td className="px-4 py-2.5 text-center">
                  {contentGrid ? (
                    <button
                      type="button"
                      onClick={() => setOpenContent(contentOpen ? null : l.email)}
                      aria-expanded={contentOpen}
                      aria-label={`Which materials ${l.name || l.email} opened`}
                      className="inline-flex items-center gap-1 font-medium text-primary underline-offset-2 hover:underline"
                    >
                      {c.contentOpened}
                      <span aria-hidden className={`text-micro transition-transform ${contentOpen ? "rotate-180" : ""}`}>▾</span>
                    </button>
                  ) : (
                    <span title="Pick a course to see which materials">
                      <Num value={c.contentOpened} />
                    </span>
                  )}
                </td>
              )}
              {showAttended && <td className="px-4 py-2.5 text-center"><Num value={c.attended} /></td>}
              {showSubmitted && <td className="px-4 py-2.5 text-center"><Num value={c.submitted} /></td>}
              <td className="px-4 py-2.5 text-center">
                {l.surveys > 0 ? (
                  <button
                    type="button"
                    onClick={() => setOpenSurveys(open ? null : l.email)}
                    aria-expanded={open}
                    className="inline-flex items-center gap-1 font-medium text-primary underline-offset-2 hover:underline"
                  >
                    {l.surveys}
                    <span aria-hidden className={`text-micro transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
                  </button>
                ) : (
                  <Num value={0} />
                )}
              </td>
            </tr>
            {contentOpen && contentGrid && (
              <tr className="bg-paper-tint">
                <td colSpan={totalCols} className="px-4 py-2.5">
                  <p className="mb-1.5 text-micro font-semibold uppercase tracking-wide text-ink-faint">
                    Materials opened by {l.name || l.email}, course to date
                  </p>
                  <LearnerMaterials grid={contentGrid} email={l.email} />
                </td>
              </tr>
            )}
            {open && (
              <tr className="bg-paper-tint">
                <td colSpan={totalCols} className="px-4 py-2.5">
                  <p className="mb-1.5 text-micro font-semibold uppercase tracking-wide text-ink-faint">
                    Surveys completed by {l.name || l.email}
                  </p>
                  <ul className="flex flex-wrap gap-x-4 gap-y-1">
                    {l.surveyList.map((sv, i) => (
                      <li key={`${sv.type}-${i}`} className="text-xs text-ink-soft">
                        <span className="font-medium text-ink">{surveyTitle(sv.type)}</span>
                        {sv.completedAt && (
                          <span className="text-ink-faint"> · {formatShortDate(sv.completedAt)}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </td>
              </tr>
            )}
            </Fragment>
            );
          })}
          {filtered.length === 0 && (
            <tr>
              <td colSpan={totalCols} className="px-4 py-8 text-center text-ink-faint">
                {learners.length === 0
                  ? "No learners in this program yet."
                  : "No learners match that filter."}
              </td>
            </tr>
          )}
        </DataTable>
        )}
        <p className="text-micro leading-relaxed text-ink-faint">
          &ldquo;Engaged&rdquo; = watched a video, attended a session, or submitted work.
          Logins-over-time, time-in-platform, and video&nbsp;% watched aren&rsquo;t tracked yet
          &mdash; coming with deeper event tracking.
        </p>
      </section>
    </div>
  );
}

// One step of the inline activation strip: count, quiet label, optional share.
function FunnelStep({ value, label, pct }: { value: number; label: string; pct?: string }) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span className="font-semibold tabular-nums text-ink">{value.toLocaleString()}</span>
      <span className="text-ink-soft">{label}</span>
      {pct && <span className="text-xs text-ink-faint">{pct}</span>}
    </span>
  );
}

// Human label for a survey_type slug. A few known types get a clean name; the
// rest fall back to title-cased slug so a new survey never renders as a raw id.
const SURVEY_TITLES: Record<string, string> = {
  "bcc-learner-intake": "Learner Intake",
  "security-plus-application": "Security+ Application",
  "comptia-security-application": "Security+ Application",
  "comptia-security-agreement": "Security+ Participation Agreement",
  "comptia-security-pre": "Security+ Pre-Program Survey",
  "comptia-security-post": "Security+ Post-Program Survey",
  "network-plus-post": "Network+ Post-Program Survey",
  "security-plus-post": "Security+ End-of-Cohort Survey",
  "catalyst-participation-agreement": "Catalyst Participation Agreement",
};
function surveyTitle(type: string): string {
  return (
    SURVEY_TITLES[type] ??
    type.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

// Client-side CSV of the (filtered) learner rows: lets staff hand off
// engagement data without re-running the export scripts.
async function downloadEngagementCsv(learners: EngagementLearner[], programName: string, track: string, trackName: string | null, trackNames: Map<string, string>, hiddenSlugs: Set<string>) {
  // ZIP, state and birthday are not on the page; fetch them for this export only.
  let extras: Awaited<ReturnType<typeof getLearnerExportExtras>>;
  try {
    extras = await getLearnerExportExtras(learners.map((l) => l.id));
  } catch {
    window.alert("Could not load ZIP, state and birthday, so the export was cancelled. Try again.");
    return;
  }
  const header = ["Name", "Email", "Courses", "ZIP", "State", "Birthday", "Age", "Signed up", "Last active", "Content opened", "Attended", "Submitted", "Surveys"];
  // Match the table: when a track is selected, export that track's counts, not
  // the learner's program-wide totals.
  const rows = learners.map((l) => {
    const c = track ? l.byTrack[track] ?? { contentOpened: 0, attended: 0, submitted: 0 } : l;
    const courses = l.tracks
      .filter((slug) => !hiddenSlugs.has(slug))
      .map((slug) => trackNames.get(slug) ?? slug)
      .join("; ");
    return [l.name, l.email, courses, extras[l.id]?.zip, extras[l.id]?.state, extras[l.id]?.date_of_birth, extras[l.id]?.age, l.signedUp, l.lastActive, c.contentOpened, c.attended, c.submitted, l.surveys];
  });
  // Name the file after the scope actually exported (program, or the selected
  // track) so a track-filtered download isn't mistaken for the whole program.
  downloadCsv(`${fileSlug(trackName || programName) || "program"}-engagement.csv`, header, rows);
}
