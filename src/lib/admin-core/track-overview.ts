// The course-settings write behind Admin → Edit course. Lives here, not in the
// "use server" action file, so the Slack agent (no cookie session, the actor is
// resolved from the Slack user) runs the exact same code path the admin does.
// Callers prove the actor's capability before calling; this enforces the
// program boundary and does the write, the TA recap and the revalidation.

import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { assertTrackInActorProgram, resolveProgramForActor, type AdminActor } from "@/app/dashboard/admin/actions-shared";
import type { OfficeHour } from "@/lib/programs/types";
import {
  changedFields,
  isAssistantOn,
  listPhrase,
  OVERVIEW_FIELD_LABELS,
  recordTaChange,
} from "@/lib/ta-changes";

type Svc = ReturnType<typeof createServiceClient>;

export type TrackOverviewPatch = {
  name?: string | null;
  short_name?: string | null;
  description?: string | null;
  instructor?: string | null;
  start_date?: string | null;
  total_weeks?: number | null;
  unit_label?: string | null;
  sessions_per_week?: number | null;
  last_session_day_offset?: number | null;
  session_times?: string[] | null;
  week_summaries?: { week: number; topic: string; icon: string; date?: string; label?: string }[] | null;
  default_reflection_prompts?: string[] | null;
  submissions_enabled?: boolean | null;
  reflections_enabled?: boolean | null;
  exit_survey_enabled?: boolean | null;
  staff_cohort?: boolean | null;
  sequential_gating?: boolean | null;
  office_hours?: OfficeHour[] | null;
};

/** Thrown when a compare-and-swap write finds the row changed since it was read. */
export class StaleWriteError extends Error {
  constructor() {
    super("The course changed since it was read.");
    this.name = "StaleWriteError";
  }
}

export async function saveTrackOverviewCore(
  actor: AdminActor & { svc: Svc; userId: string },
  trackSlug: string,
  patch: TrackOverviewPatch,
  programSlug: string,
  /** Slack path only: refuse the write unless updated_at still equals this
   *  (null = the row must not have been touched). The admin form omits it. */
  opts?: { expectedUpdatedAt: string | null },
) {
  const { svc, userId } = actor;

  const programId = await resolveProgramForActor(actor, svc, programSlug);
  // Without this, a row for another program's course slug could be filed under
  // the actor's program, pulling that course into their analytics scope.
  await assertTrackInActorProgram(actor, svc, trackSlug);

  // Empty-string text fields become null (= "use TS default") so admins can
  // clear an override without nuking their row. Numeric/array fields pass
  // through unchanged; the caller is expected to send null when clearing.
  const blankToNull = <V>(v: V | undefined): V | null | undefined => {
    if (v === undefined) return undefined;
    if (typeof v === "string" && v.trim() === "") return null;
    return v;
  };

  const row: Record<string, unknown> = {
    program_id: programId,
    track_slug: trackSlug,
    updated_at: new Date().toISOString(),
    updated_by: userId,
  };
  if ("name" in patch) row.name = blankToNull(patch.name);
  // Keep short_name in sync with name unless the caller explicitly overrides it.
  if ("short_name" in patch) row.short_name = blankToNull(patch.short_name);
  else if ("name" in patch) row.short_name = blankToNull(patch.name);
  if ("description" in patch) row.description = blankToNull(patch.description);
  if ("instructor" in patch) row.instructor = blankToNull(patch.instructor);
  if ("start_date" in patch) row.start_date = blankToNull(patch.start_date);
  if ("total_weeks" in patch) row.total_weeks = patch.total_weeks;
  if ("unit_label" in patch) row.unit_label = blankToNull(patch.unit_label?.trim());
  if ("sessions_per_week" in patch) row.sessions_per_week = patch.sessions_per_week;
  if ("last_session_day_offset" in patch)
    row.last_session_day_offset = patch.last_session_day_offset;
  if ("session_times" in patch) row.session_times = patch.session_times;
  if ("week_summaries" in patch) row.week_summaries = patch.week_summaries;
  if ("default_reflection_prompts" in patch)
    row.default_reflection_prompts = patch.default_reflection_prompts;
  if ("submissions_enabled" in patch)
    row.submissions_enabled = patch.submissions_enabled;
  if ("reflections_enabled" in patch)
    row.reflections_enabled = patch.reflections_enabled;
  if ("exit_survey_enabled" in patch)
    row.exit_survey_enabled = patch.exit_survey_enabled;
  if ("staff_cohort" in patch) row.staff_cohort = patch.staff_cohort;
  if ("sequential_gating" in patch)
    row.sequential_gating = patch.sequential_gating;
  if ("office_hours" in patch) row.office_hours = patch.office_hours;

  const asAssistant = await isAssistantOn(svc, actor, trackSlug);
  const before = asAssistant
    ? (
        await svc
          .from("track_overrides")
          .select("*")
          .eq("program_id", programId)
          .eq("track_slug", trackSlug)
          .maybeSingle()
      ).data
    : null;

  let error: { message: string } | null;
  if (opts) {
    const { updated_at, ...changes } = row;
    let q = svc.from("track_overrides").update({ ...changes, updated_at }).eq("program_id", programId).eq("track_slug", trackSlug);
    q = opts.expectedUpdatedAt ? q.eq("updated_at", opts.expectedUpdatedAt) : q.is("updated_at", null);
    const res = await q.select("track_slug");
    error = res.error;
    if (!error && (res.data?.length ?? 0) === 0) throw new StaleWriteError();
  } else {
    error = (await svc.from("track_overrides").upsert(row, { onConflict: "program_id,track_slug" })).error;
  }
  if (error) {
    console.error(`[saveTrackOverview] ${trackSlug}:`, error.message);
    throw new Error(error.message);
  }

  if (asAssistant) {
    const changed = changedFields(before, row, OVERVIEW_FIELD_LABELS);
    if (changed.length > 0) {
      await recordTaChange(svc, {
        actorId: userId,
        trackSlug,
        programId,
        action: "course_settings",
        summary: `Course settings: changed the ${listPhrase(changed)}`,
      });
    }
  }

  // Bust every page that renders track metadata so the edit propagates
  // immediately, dashboard grid, track overview, week pages, admin.
  revalidatePath("/dashboard", "page");
  revalidatePath(`/dashboard/track/${trackSlug}`, "page");
  revalidatePath(`/dashboard/track/${trackSlug}/[week]`, "page");
  revalidatePath("/dashboard/admin", "page");
  revalidatePath(`/join/${programSlug}`, "page");

  return { success: true };
}
