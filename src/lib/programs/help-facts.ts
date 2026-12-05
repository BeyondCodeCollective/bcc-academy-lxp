import type { TrackConfig } from "./types";
import { numberedUnitCount } from "./unit-display";

/**
 * Start date and length for the Help page. Only a single course has dates
 * worth stating: the program default (e.g. Catalyst, 10 weeks) says nothing
 * true about a one-week course, so with zero or several courses we show none.
 */
export function helpCourseFacts(
  tracks: Pick<TrackConfig, "startDate" | "startDateTbd" | "totalWeeks" | "weekSummaries" | "unitLabel">[],
): { startDate: string | null; length: string } | null {
  if (tracks.length !== 1) return null;
  const t = tracks[0];
  const n = numberedUnitCount(t.weekSummaries, t.totalWeeks);
  const unit = (t.unitLabel ?? "Week").toLowerCase();
  return {
    startDate: t.startDateTbd ? null : t.startDate,
    length: `${n} ${unit}${n === 1 ? "" : "s"}`,
  };
}
