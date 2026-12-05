import { easternDayKey } from "@/lib/utils";
import { resolveMvpOfferingDates } from "./lifecycle";
import type { MvpScheduleInput } from "./schedule";
import type { MvpSessionDelivery } from "./course-performance";

// A recording is a prompt for human review, never proof that delivery occurred.
// Return session identifiers only; recording URLs stay on the server.
export function getMvpDeliveryReviewReason(
  track: MvpScheduleInput["track"], delivery: readonly MvpSessionDelivery[], asOf: Date,
): string | null {
  const { endDate } = resolveMvpOfferingDates(track);
  if (!track || !endDate || !Number.isFinite(asOf.getTime()) || endDate >= easternDayKey(asOf)) return null;
  const perUnit = track.unitLabel === "Session" ? 1 : track.sessionsPerWeek;
  if (!Number.isInteger(perUnit) || perUnit < 1 || perUnit > 3) return null;
  const pending = new Set<string>();
  for (const unit of track.weekSummaries ?? []) {
    if (unit.label) continue;
    const rows = delivery.filter(row => row.week_number === unit.week);
    for (let index = 0; index < perUnit; index++) {
      const statuses = rows.map(row => [row.status, row.status_2, row.status_3][index]);
      const hasRecording = rows.some(row => Boolean(
        [row.recording_url, row.recording_url_2, row.recording_url_3][index]?.trim(),
      ));
      if (hasRecording && !statuses.every(status => status === "completed")) {
        pending.add(`${track.unitLabel === "Session" ? "Session" : "Week"} ${unit.week}${track.unitLabel === "Session" ? "" : `, session ${index + 1}`}`);
      }
    }
  }
  if (!pending.size) return null;
  return `Delivery confirmation needed: ${[...pending].join("; ")}. A recording is present and the course end date has passed. An authorized instructor/admin should confirm delivery and, if delivered, mark the session completed in the course curriculum. A recording alone does not verify delivery.`;
}
