import "server-only";
import type { createServiceClient } from "@/lib/supabase/server";
import { participantLastActivity, type ParticipantActivity } from "./participant-progress";
import { mapLimit, MVP_DB_CONCURRENCY } from "./concurrency";

type Enrollment = { programId: string; courseSlug: string };
type Learner = { id: string; enrollments: Enrollment[] };
type Activity = { at: string | null; state: "recorded" | "none_recorded" | "unavailable" };
export type LearnerWeeklyMilestones = {
  weekNumber: number | null;
  submission: Activity;
  reflection: Activity;
  markedWatched: Activity;
};
type Result = { lastActivity: Activity; weeklyMilestones: LearnerWeeklyMilestones[] };

function projectActivity(activities: ParticipantActivity[], learnerId: string, courseSlug: string, asOf: Date): Activity {
  const result = participantLastActivity(activities, learnerId, courseSlug, asOf);
  return { at: result.at, state: result.status };
}

// Internal only: directory must come from the authorized loader, after pagination.
// Sources identify actions by learner + course, not historical enrollment attempt.
export async function loadLearnerActivity<T extends Learner>(
  db: ReturnType<typeof createServiceClient>, directory: T[], asOf = new Date(),
): Promise<Array<Omit<T, "enrollments"> & { enrollments: Array<Omit<T["enrollments"][number], keyof Result> & Result> }>> {
  const courses = new Map<string, { programId: string; courseSlug: string; learnerIds: Set<string> }>();
  for (const learner of directory) for (const enrollment of learner.enrollments) {
    const key = `${enrollment.programId}:${enrollment.courseSlug}`;
    const offering = courses.get(key) ?? { programId: enrollment.programId, courseSlug: enrollment.courseSlug, learnerIds: new Set<string>() };
    offering.learnerIds.add(learner.id);
    courses.set(key, offering);
  }
  const results = new Map<string, Map<string, Result>>();
  // One scoped read per source and 100-learner chunk covers every course at once.
  // Rows for a learner in a course they are not enrolled in are ignored below.
  const programIds = [...new Set([...courses.values()].map(course => course.programId))];
  const slugs = [...new Set([...courses.values()].map(course => course.courseSlug))];
  const learnerIds = [...new Set(directory.map(learner => learner.id))];
  const chunks: string[][] = [];
  for (let offset = 0; offset < learnerIds.length; offset += 100) chunks.push(learnerIds.slice(offset, offset + 100));
  const sources = ["submissions", "reflections", "week_progress"] as const;
  const jobs = chunks.flatMap(chunk => sources.map(source => ({ chunk, source })));
  const found = await mapLimit(jobs, MVP_DB_CONCURRENCY, async ({ chunk, source }) => {
    const rows: Array<ParticipantActivity & { key: string }> = [];
    const video = source === "week_progress";
    let cursor: string | null = null;
    while (true) {
      let query = db.from(source)
        .select(video ? "id,program_id,user_id,track_slug,week_number,video_watched_at" : "id,program_id,student_id,track_slug,week_number,submitted_at")
        .in("program_id", programIds).in("track_slug", slugs).in(video ? "user_id" : "student_id", chunk).order("id").limit(500);
      if (cursor !== null) query = query.gt("id", cursor);
      const { data, error } = await query;
      if (error || !Array.isArray(data)) throw new Error("Unable to load complete learner activity.");
      if (!data.length) break;
      for (const row of data) {
        const record: Record<string, unknown> = row;
        const learnerId = record[video ? "user_id" : "student_id"];
        if (
          typeof learnerId !== "string" || !chunk.includes(learnerId) ||
          typeof record.program_id !== "string" || !programIds.includes(record.program_id) ||
          typeof record.track_slug !== "string" || !slugs.includes(record.track_slug)
        ) throw new Error("Learner activity scope mismatch.");
        const key = `${record.program_id}:${record.track_slug}`;
        if (!courses.get(key)?.learnerIds.has(learnerId)) continue;
        const timestamp = record[video ? "video_watched_at" : "submitted_at"];
        // Never interpret timezone-free values using the server's local zone.
        const at = timestamp === null ? null : typeof timestamp === "string" && /(Z|[+-]\d{2}:\d{2})$/.test(timestamp) ? timestamp : "invalid";
        const week = record.week_number;
        // Preserve unmapped historical activity without inventing a week.
        const weekNumber = typeof week === "number" && Number.isSafeInteger(week) && week > 0 ? week : 0;
        rows.push({ key, learnerId, courseSlug: record.track_slug, kind: video ? "video" : source === "submissions" ? "submission" : "reflection", weekNumber, at });
      }
      const next: unknown = data[data.length - 1].id;
      if (typeof next !== "string" || !next || (cursor !== null && next <= cursor)) throw new Error("Learner activity pagination did not advance.");
      cursor = next;
    }
    return { source, rows };
  });
  // Sources in a fixed order keep each learner's activity list stable.
  const byLearnerCourse = new Map<string, ParticipantActivity[]>();
  for (const source of sources) for (const job of found) if (job.source === source) for (const { key, ...activity } of job.rows) {
    const id = `${key}:${activity.learnerId}`;
    byLearnerCourse.set(id, [...(byLearnerCourse.get(id) ?? []), activity]);
  }
  for (const [key, { courseSlug, learnerIds: ids }] of courses) {
    const byLearner = new Map<string, Result>();
    for (const learnerId of ids) {
      const scoped = byLearnerCourse.get(`${key}:${learnerId}`) ?? [];
      const weeks = [...new Set(scoped.map(activity => activity.weekNumber))].sort((a, b) =>
        a === 0 ? 1 : b === 0 ? -1 : a - b);
      const weeklyMilestones = weeks.map(week => {
        const records = scoped.filter(activity => activity.weekNumber === week);
        const milestone = (kind: ParticipantActivity["kind"]) => projectActivity(records.filter(activity => activity.kind === kind), learnerId, courseSlug, asOf);
        return { weekNumber: week || null, submission: milestone("submission"), reflection: milestone("reflection"), markedWatched: milestone("video") };
      });
      byLearner.set(learnerId, { lastActivity: projectActivity(scoped, learnerId, courseSlug, asOf), weeklyMilestones });
    }
    results.set(key, byLearner);
  }
  return directory.map(learner => ({ ...learner, enrollments: learner.enrollments.map(enrollment => ({
    ...(enrollment as T["enrollments"][number]), ...results.get(`${enrollment.programId}:${enrollment.courseSlug}`)!.get(learner.id)!,
  })) }));
}
