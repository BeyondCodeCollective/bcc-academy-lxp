import type { MvpSummary } from "@/lib/mvp/types";
import { MVP_SELF_PACED_ACTIVE_DEFINITION } from "@/lib/mvp/self-paced-active";
import { OverviewStat } from "./overview-stat";

export function OverviewActive({ summary }: { summary: MvpSummary }) {
  return <div>
    <OverviewStat label="Active learners" value={summary.uniqueActiveLearners ?? null} coverage={summary.activeCoverage} />
    <p className="mt-2 text-xs text-ink-soft">Unique learners across evaluated courses. {MVP_SELF_PACED_ACTIVE_DEFINITION}</p>
  </div>;
}
