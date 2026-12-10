import type { KpiCoverage } from "@/lib/mvp/kpi-coverage";

// One number per tile. Coverage is a small chip; the caveat for partial totals
// is written once under the grid (see `hasPartialTotal`), not on every tile.
export function hasPartialTotal(items: Array<{ coverage?: KpiCoverage }>): boolean {
  return items.some(({ coverage }) => coverage !== undefined && coverage.evaluated < coverage.total);
}

export function OverviewStat({ label, value, coverage }: {
  label: string; value: number | null; coverage?: KpiCoverage;
}) {
  const partial = value === null && coverage !== undefined && coverage.evaluated < coverage.total;
  const shown = value ?? coverage?.value ?? null;
  return <div className="min-w-0 rounded-lg border border-rule bg-white p-3">
    <dt className="text-xs text-ink-soft">{label}</dt>
    <dd className={`mt-1 font-semibold tabular-nums text-ink ${shown === null ? "text-base" : "text-3xl"}`}>{shown === null ? "Unavailable" : shown.toLocaleString("en-US")}</dd>
    {coverage && coverage.total > 0 && <p className="mt-1 text-xs text-ink-soft">{partial ? `${coverage.evaluated} of ${coverage.total} courses` : `${coverage.total} ${coverage.total === 1 ? "course" : "courses"}`}</p>}
  </div>;
}
