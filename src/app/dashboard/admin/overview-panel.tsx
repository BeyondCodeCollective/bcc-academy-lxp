import { getProgram } from "@/lib/programs/server";
import { resolveProgramScope } from "@/lib/programs/scope";
import { getInsightsData } from "@/lib/analytics/insights-cache";
import { computeOverviewSummary } from "@/lib/analytics/overview-summary";
import { HorizontalBarChart } from "@/components/charts/horizontal-bar-chart";
import { DonutChart } from "@/components/charts/donut-chart";
import { StatCard } from "@/components/stats/stat-card";
import { COBALT_FAMILY } from "@/components/stats/palette";

const PHASE_LABELS: Record<string, string> = {
  foundation: "Foundation",
  core: "Core",
  workshop: "Workshops",
  exit: "Exit",
};

// Overview strip at the top of Admin > Analytics (it used to be the standalone
// /dashboard/insights page). Scoped to the program in context, exactly as that
// page was: Catalyst aggregates its underlying programs, others scope to
// themselves. The caller renders this for super-admins only, so no admin gains
// cross-program numbers.
export async function OverviewPanel() {
  const program = await getProgram();
  const scope = await resolveProgramScope(program.slug);
  const d = await getInsightsData(scope);

  const tracks = program.tracks ?? [];
  const s = computeOverviewSummary({
    students: d.allStudents,
    studentTracks: d.studentTracks,
    alumni: d.alumni,
    trackNames: new Map(tracks.map((t) => [t.slug, t.shortName || t.name])),
    trackPhases: new Map(tracks.map((t) => [t.slug, t.phase ?? "other"])),
  });

  // Phases are categorical, told apart by cobalt lightness rather than hue. A
  // single segment collapses to a thick ring with no insight, so skip it.
  const phaseSegments = s.phaseData.map((p, i) => ({
    label: PHASE_LABELS[p.key] ?? p.key,
    value: p.value,
    color: COBALT_FAMILY[i % COBALT_FAMILY.length],
  }));

  return (
    <section aria-label="Overview" className="space-y-3">
      <div>
        <h2 className="text-micro font-semibold uppercase tracking-[0.16em] text-ink-faint">Overview</h2>
        <p className="mt-1 text-sm text-ink-soft">
          {program.slug === "catalyst" ? "Across all Catalyst programs." : program.name}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <StatCard value={s.totalStudents} label="Students" hint="enrolled" />
        <StatCard value={s.alumniCount} label="Alumni" hint="unique by email" />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {phaseSegments.length >= 2 && (
          <DonutChart
            title="Students by phase"
            segments={phaseSegments}
            centerValue={s.totalStudents.toLocaleString()}
            centerLabel="students"
          />
        )}
        <HorizontalBarChart
          title="Students per track"
          data={s.trackData}
          barClass="bg-primary"
          unit="students"
          totalCaption={{ value: s.trackCount, label: `track${s.trackCount === 1 ? "" : "s"}` }}
        />
      </div>
    </section>
  );
}
