import { isLearnerOnCourse } from "@/lib/programs/staff-cohort";

// Pure aggregation for the nightly rollup (docs/analytics-rollups.md). The cron
// fetches rows and passes them in; nothing here touches the database and no
// learner id leaves this function: output is counts only.

const DAY_MS = 24 * 60 * 60 * 1000;

type Person = {
  id: string;
  role?: string | null;
  is_test?: boolean | null;
  is_staff?: boolean | null;
  last_activity_at?: string | null;
};

export type RollupInput = {
  /** program_id -> its course slugs (TS configs plus builder courses) */
  slugsByProgram: Map<string, Set<string>>;
  staffCohortSlugs: Set<string>;
  people: Person[];
  enrollments: { student_id: string; track_slug: string }[];
  /** week_progress rows with video_watched_at set */
  videos: { user_id: string; track_slug: string }[];
  /** week_progress rows watched inside the flow day (only those are counted) */
  flowVideos?: { user_id: string; track_slug: string; video_watched_at: string }[];
  /** attendance rows; only those inside the flow day are counted */
  checkins: { student_id: string; track: string; program_id: string; checked_in_at: string }[];
  /** submissions; only those inside the flow day are counted */
  submissions: { student_id: string; track_slug: string; program_id: string; submitted_at: string }[];
  /** every certificate issued (completion = certificate) */
  completions: { student_id: string; track_slug: string; program_id: string }[];
  /** program_id -> course slug -> phase (foundation | core | workshop | exit); missing = "other" */
  phasesByProgram?: Map<string, Map<string, string>>;
  /** program_id -> alumni emails (alumni_enrollments); counted unique, case-insensitive */
  alumniByProgram?: Map<string, string[]>;
  /**
   * 7-day activity and attendance history for the admin course list. Optional so
   * callers that do not need it (and older tests) can omit it.
   */
  courseList?: {
    /** week_progress rows with video_watched_at in the last 7 days */
    watched7d: { user_id: string; track_slug: string }[];
    /** distinct users with a tutor message in the last 7 days */
    tutorUsers7d: string[];
    /** distinct users with any activity_events row in the last 7 days */
    eventUsers7d: string[];
    /** every checked-in attendance row, all time (held sessions need history) */
    attendanceAll: { student_id: string; track: string; week_number: number | null; session_number: number | null; checked_in_at: string }[];
    /** submissions in the last 7 days (the flow-day slice is cut from these) */
    submissions7d: { student_id: string; track_slug: string; submitted_at: string }[];
  };
  now: number;
  /** The UTC calendar day flows are counted for: [start, end) as ISO strings. */
  flowDay: { start: string; end: string };
};

/** The full UTC day before `now`: what a 06:00 UTC run can count completely. */
export function previousUtcDay(now: number): { start: string; end: string } {
  const end = new Date(now);
  end.setUTCHours(0, 0, 0, 0);
  return { start: new Date(end.getTime() - DAY_MS).toISOString(), end: end.toISOString() };
}

export type CourseRollup = {
  program_id: string;
  track_slug: string;
  enrolled: number;
  active_1d: number;
  active_7d: number;
  checkins_prev_day: number;
  submissions_prev_day: number;
  completions_total: number;
  /** learners active on the course in the last 7 days by any signal (watched, submitted, attended, tutor, browsing) */
  active_7d_signals: number;
  /** learners who attended every held session; null when no session has any check-in */
  full_attendance: number | null;
  /** distinct sessions somebody checked into */
  sessions_held: number;
};

export type ProgramRollup = {
  program_id: string;
  total_accounts: number;
  active_1d: number;
  active_7d: number;
  video_views_total: number;
  checkins_prev_day: number;
  submissions_prev_day: number;
  completions_total: number;
  /** lessons watched during the flow day (week_progress.video_watched_at) */
  videos_prev_day: number;
  /** distinct learners with a lesson, check-in or submission during the flow day */
  active_flow_prev_day: number;
  /** distinct alumni by email (alumni_enrollments) */
  alumni_total: number;
  /** distinct learners per phase; a learner in two core courses counts once toward core */
  enrolled_by_phase: Record<string, number>;
};

export function buildRollups(i: RollupInput): { courses: CourseRollup[]; programs: ProgramRollup[] } {
  const oneDayAgo = new Date(i.now - DAY_MS).toISOString();
  const sevenDaysAgo = new Date(i.now - 7 * DAY_MS).toISOString();
  const inDay = (ts: string) => ts >= i.flowDay.start && ts < i.flowDay.end;
  const checkins = i.checkins.filter((r) => inDay(r.checked_in_at));
  const submissions = i.submissions.filter((r) => inDay(r.submitted_at));
  const personById = new Map(i.people.map((p) => [p.id, p]));

  // course key -> learners enrolled on it
  const key = (programId: string, slug: string) => `${programId}\u0000${slug}`;
  const membersByCourse = new Map<string, Set<string>>();
  for (const e of i.enrollments) {
    const p = personById.get(e.student_id);
    if (!p || !isLearnerOnCourse(p, e.track_slug, i.staffCohortSlugs)) continue;
    for (const [programId, slugs] of i.slugsByProgram) {
      if (!slugs.has(e.track_slug)) continue;
      const k = key(programId, e.track_slug);
      let set = membersByCourse.get(k);
      if (!set) { set = new Set(); membersByCourse.set(k, set); }
      set.add(e.student_id);
    }
  }

  // A learner on any course (the list's attendance reads exactly these people),
  // and anyone with a non-course-scoped signal (tutor chat, browsing).
  const learnerIds = new Set<string>();
  for (const set of membersByCourse.values()) for (const id of set) learnerIds.add(id);
  const anywhere = new Set<string>([...(i.courseList?.tutorUsers7d ?? []), ...(i.courseList?.eventUsers7d ?? [])]);

  const courses: CourseRollup[] = [];
  const programs: ProgramRollup[] = [];
  for (const [programId, slugs] of i.slugsByProgram) {
    const programMembers = new Set<string>();
    const programCourses: CourseRollup[] = [];
    for (const slug of slugs) {
      const members = membersByCourse.get(key(programId, slug)) ?? new Set<string>();
      for (const m of members) programMembers.add(m);
      const inCourse = (id: string) => members.has(id);
      let active1d = 0, active7d = 0;
      for (const id of members) {
        const act = personById.get(id)?.last_activity_at;
        if (act) { if (act >= oneDayAgo) active1d++; if (act >= sevenDaysAgo) active7d++; }
      }
      // Course list stats (same rules as getCourseRosterStats): active by any
      // 7-day signal, and full attendance against sessions somebody checked into.
      let active7dSignals = 0;
      let fullAttendance: number | null = null;
      let sessionsHeld = 0;
      const cl = i.courseList;
      if (cl) {
        const inTrack = new Set<string>();
        for (const w of cl.watched7d) if (w.track_slug === slug) inTrack.add(w.user_id);
        for (const r of cl.submissions7d) if (r.track_slug === slug && r.submitted_at >= sevenDaysAgo) inTrack.add(r.student_id);
        const held = new Set<string>();
        const attendedBy = new Map<string, Set<string>>();
        for (const r of cl.attendanceAll) {
          if (r.track !== slug || !learnerIds.has(r.student_id)) continue;
          if (r.checked_in_at >= sevenDaysAgo) inTrack.add(r.student_id);
          const k = `${r.week_number}-${r.session_number}`;
          held.add(k);
          let set = attendedBy.get(r.student_id);
          if (!set) { set = new Set(); attendedBy.set(r.student_id, set); }
          set.add(k);
        }
        for (const id of members) if (inTrack.has(id) || anywhere.has(id)) active7dSignals++;
        sessionsHeld = held.size;
        if (held.size > 0 && attendedBy.size > 0) {
          fullAttendance = 0;
          for (const id of members) if (attendedBy.get(id)?.size === held.size) fullAttendance++;
        }
      }
      programCourses.push({
        program_id: programId,
        track_slug: slug,
        enrolled: members.size,
        active_1d: active1d,
        active_7d: active7d,
        checkins_prev_day: checkins.filter((r) => r.program_id === programId && r.track === slug && inCourse(r.student_id)).length,
        submissions_prev_day: submissions.filter((r) => r.program_id === programId && r.track_slug === slug && inCourse(r.student_id)).length,
        completions_total: i.completions.filter((r) => r.program_id === programId && r.track_slug === slug && inCourse(r.student_id)).length,
        active_7d_signals: active7dSignals,
        full_attendance: fullAttendance,
        sessions_held: sessionsHeld,
      });
    }
    courses.push(...programCourses);

    let active1d = 0, active7d = 0;
    for (const id of programMembers) {
      const act = personById.get(id)?.last_activity_at;
      if (act) { if (act >= oneDayAgo) active1d++; if (act >= sevenDaysAgo) active7d++; }
    }
    let views = 0;
    for (const w of i.videos) if (slugs.has(w.track_slug) && programMembers.has(w.user_id)) views++;
    // Distinct (learner, phase) pairs, the same rule the Overview strip used
    // when it counted live: one person in two core courses is one core learner.
    const phases = i.phasesByProgram?.get(programId);
    const phasePairs = new Set<string>();
    for (const slug of slugs) {
      const phase = phases?.get(slug) ?? "other";
      for (const m of membersByCourse.get(key(programId, slug)) ?? []) phasePairs.add(`${m}\u0000${phase}`);
    }
    const enrolledByPhase: Record<string, number> = {};
    for (const pair of phasePairs) {
      const phase = pair.split("\u0000")[1];
      enrolledByPhase[phase] = (enrolledByPhase[phase] ?? 0) + 1;
    }
    // Same membership the per-course flow columns use: enrolled on that course.
    const inProgramCourse = (slug: string, id: string) => membersByCourse.get(key(programId, slug))?.has(id) ?? false;
    const flowActive = new Set<string>();
    let flowVideos = 0;
    for (const v of i.flowVideos ?? []) {
      if (!inDay(v.video_watched_at) || !inProgramCourse(v.track_slug, v.user_id)) continue;
      flowVideos++;
      flowActive.add(v.user_id);
    }
    for (const r of checkins) if (r.program_id === programId && inProgramCourse(r.track, r.student_id)) flowActive.add(r.student_id);
    for (const r of submissions) if (r.program_id === programId && inProgramCourse(r.track_slug, r.student_id)) flowActive.add(r.student_id);
    const alumni = new Set((i.alumniByProgram?.get(programId) ?? []).map((e) => (e || "").toLowerCase()).filter(Boolean));
    const sum = (f: (c: CourseRollup) => number) => programCourses.reduce((n, c) => n + f(c), 0);
    programs.push({
      program_id: programId,
      total_accounts: programMembers.size,
      active_1d: active1d,
      active_7d: active7d,
      video_views_total: views,
      checkins_prev_day: sum((c) => c.checkins_prev_day),
      submissions_prev_day: sum((c) => c.submissions_prev_day),
      completions_total: sum((c) => c.completions_total),
      videos_prev_day: flowVideos,
      active_flow_prev_day: flowActive.size,
      alumni_total: alumni.size,
      enrolled_by_phase: enrolledByPhase,
    });
  }
  return { courses, programs };
}
