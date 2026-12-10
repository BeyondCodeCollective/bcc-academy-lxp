// Server-side query builder for the admin People tab.
//
// The tab used to ship the whole roster (and every enrollment row) to the
// browser and filter it there. This module keeps the roster on the server:
// the browser asks (via URL params) and receives one capped page plus count
// queries for the headline numbers.
//
// Scope rules mirror the old page-level filtering exactly:
//   - members = stamped to one of the program ids, OR any super_admin, OR
//     enrolled in one of the program's courses (stamped elsewhere, see strays);
//   - internal QA logins (is_test) never appear;
//   - a course-scoped grant or an instructor narrows to people enrolled in the
//     permitted courses (plus the actor).

import type { SupabaseClient } from "@supabase/supabase-js";
import type { StudentRow } from "@/app/dashboard/admin/admin-shared";
import type { StudentTrackRow, InstructorTrackRow } from "@/app/dashboard/admin/actions";

/** Rows shown when nothing is typed: staff, then the most recently active learners. */
export const RECENT_LEARNER_CAP = 25;
/** Hard ceiling on any one page of results. */
export const PAGE_CAP = 50;
/** Ceiling on ids returned for "select everyone matching" bulk assign. */
export const BULK_ID_CAP = 1000;

export const PEOPLE_ROLES = ["all", "student", "instructor", "admin"] as const;
export type PeopleRole = (typeof PEOPLE_ROLES)[number];

export type PeopleQuery = {
  q: string;
  role: PeopleRole;
  /** Track slug, or "all". Validated against the program's tracks by the caller. */
  track: string;
};

export type PeopleScope = {
  programIds: string[];
  /** Every course slug in the program (globally unique, unlike program_id stamps). */
  programTrackSlugs: string[];
  /** Courses the actor may see people from (grant and/or instructor scope); null = no narrowing. */
  trackScope: string[] | null;
  actorId: string | null;
};

export type PeopleCounts = {
  /** Matching accounts with role student. */
  joined: number;
  /** Matching accounts with any other role. */
  staff: number;
  /** Pending people (no account) who were invited. */
  invited: number;
  /** Pending people (no account) allowlisted but not invited. */
  allowlisted: number;
};

export type PeopleResult = {
  mode: "default" | "search";
  students: StudentRow[];
  studentTracks: StudentTrackRow[];
  instructorTracks: InstructorTrackRow[];
  /** Accounts matching the filters (not just the rows on screen). */
  total: number;
  counts: PeopleCounts;
};

/** Everything the People tab needs to describe the page it is showing. */
export type PeopleView = {
  query: PeopleQuery;
  mode: "default" | "search";
  /** Account rows on screen / matching the filters. */
  shown: number;
  total: number;
  pageCap: number;
  recentCap: number;
  /** Pending (no account) rows on screen / matching. */
  pendingShown: number;
  pendingTotal: number;
  counts: PeopleCounts;
};

/**
 * Courses whose people the actor may see: the intersection of a course-scoped
 * grant and an instructor's own assignments. null = no narrowing.
 */
export function peopleTrackScope(
  grantScope: string[] | null,
  instructorTracks: string[],
): string[] | null {
  const mine = instructorTracks.length > 0 ? instructorTracks : null;
  if (!grantScope && !mine) return null;
  return (grantScope ?? mine!).filter((t) => (mine ? mine.includes(t) : true));
}

/** Program courses valid as a track filter for this actor. */
export function peopleVisibleTracks(
  programTracks: string[],
  grantScope: string[] | null,
  instructorTracks: string[],
): string[] {
  const scope = peopleTrackScope(grantScope, instructorTracks);
  return scope ? programTracks.filter((t) => scope.includes(t)) : programTracks;
}

export const STUDENT_COLUMNS =
  "id, first_name, last_name, email, role, is_staff, cohort_id, last_seen_at, last_activity_at, zip, state, date_of_birth";

/**
 * Parse URL search params into a query. Unknown roles fall back to "all"; a
 * track not in `validTracks` falls back to "all" so a stale bookmark can't
 * produce an empty-looking page.
 */
export function parsePeopleQuery(
  sp: { q?: string; role?: string; track?: string },
  validTracks: string[],
): PeopleQuery {
  const role = (PEOPLE_ROLES as readonly string[]).includes(sp.role ?? "")
    ? (sp.role as PeopleRole)
    : "all";
  const track = sp.track && validTracks.includes(sp.track) ? sp.track : "all";
  return { q: (sp.q ?? "").trim().slice(0, 100), role, track };
}

export function isDefaultQuery(q: PeopleQuery): boolean {
  return !q.q && q.role === "all" && q.track === "all";
}

/**
 * Split free text into search tokens that are safe inside a PostgREST `or`
 * filter. Commas, parentheses, quotes, backslashes and the LIKE wildcards
 * `%`/`*` would change the filter's meaning, so they are dropped. Each token
 * must match name or email, so "jane doe" finds Jane Doe like the old
 * client-side concatenated match did.
 */
export function searchTokens(raw: string): string[] {
  return raw
    .replace(/[,()"'\\%*]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 5);
}

type Svc = SupabaseClient;
// The builder is deliberately loose: supabase-js's generics are enormous and a
// test double has to satisfy it too. Every call site below is covered by tests.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Builder = any;

/** Apply program scope, test-account exclusion and the actor's filters. */
function scoped(
  svc: Svc,
  scope: PeopleScope,
  query: PeopleQuery,
  strayIds: string[],
  select: string,
  opts?: { count?: "exact"; head?: boolean },
): Builder {
  const needsEnrollmentJoin = query.track !== "all" || scope.trackScope !== null;
  // Inner-join embed (enrollment filters): keeps only students holding a
  // matching enrollment and never duplicates a student enrolled in several
  // of the allowed courses.
  let b: Builder = svc
    .from("students")
    .select(needsEnrollmentJoin ? `${select}, student_tracks!inner(student_id)` : select, opts)
    .eq("is_test", false);

  if (needsEnrollmentJoin) {
    if (query.track !== "all") {
      b = b.eq("student_tracks.track_slug", query.track);
    } else if (scope.trackScope) {
      b = b.in("student_tracks.track_slug", scope.trackScope);
    }
  } else {
    const parts = [
      scope.programIds.length > 0 ? `program_id.in.(${scope.programIds.join(",")})` : null,
      "role.eq.super_admin",
      strayIds.length > 0 ? `id.in.(${strayIds.join(",")})` : null,
    ].filter(Boolean);
    b = b.or(parts.join(","));
  }

  if (query.role !== "all") b = b.eq("role", query.role);
  for (const token of searchTokens(query.q)) {
    b = b.or(`first_name.ilike.%${token}%,last_name.ilike.%${token}%,email.ilike.%${token}%`);
  }
  return b;
}

/**
 * Students enrolled in this program's courses but stamped to another program
 * (signed up on a different surface). They belong on this roster because
 * membership is defined by enrollment, so they must be OR-ed into the scope.
 * Only ids come back, and almost always zero of them.
 */
async function findStrays(svc: Svc, scope: PeopleScope): Promise<string[]> {
  if (scope.trackScope !== null || scope.programTrackSlugs.length === 0) return [];
  const { data: enrolled } = await svc
    .from("student_tracks")
    .select("student_id")
    .in("track_slug", scope.programTrackSlugs);
  const ids = Array.from(new Set(((enrolled ?? []) as { student_id: string }[]).map((r) => r.student_id)));
  if (ids.length === 0) return [];
  const stamped = scope.programIds.length > 0 ? `program_id.is.null,program_id.not.in.(${scope.programIds.join(",")})` : "program_id.is.null,program_id.not.is.null";
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
  const results = await Promise.all(
    chunks.map((c) => svc.from("students").select("id").in("id", c).eq("is_test", false).or(stamped)),
  );
  return results.flatMap((r) => ((r.data ?? []) as { id: string }[]).map((x) => x.id));
}

const byRecentActivity = (b: Builder): Builder =>
  b
    .order("last_activity_at", { ascending: false, nullsFirst: false })
    .order("last_seen_at", { ascending: false, nullsFirst: false });

const byName = (b: Builder): Builder =>
  b.order("last_name", { ascending: true }).order("first_name", { ascending: true });

/**
 * One page of people for the tab, with enrollments for exactly those people.
 *
 * Default view (no query): every staff row (capped) plus the most recently
 * active learners. With a query or filter: matches ordered by name, capped.
 */
export async function searchPeople(
  svc: Svc,
  scope: PeopleScope,
  query: PeopleQuery,
): Promise<Omit<PeopleResult, "counts"> & { counts: Pick<PeopleCounts, "joined" | "staff"> }> {
  const strayIds = await findStrays(svc, scope);
  const mode = isDefaultQuery(query) ? "default" : "search";
  const sc = (select: string, opts?: { count?: "exact"; head?: boolean }) =>
    scoped(svc, scope, query, strayIds, select, opts);

  const [rowsRes, joinedRes, staffRes] = await Promise.all([
    mode === "default"
      ? Promise.all([
          byName(sc(STUDENT_COLUMNS).or("role.neq.student,is_staff.eq.true")).limit(PAGE_CAP),
          byRecentActivity(sc(STUDENT_COLUMNS).eq("role", "student").eq("is_staff", false)).limit(RECENT_LEARNER_CAP),
        ])
      : Promise.all([byName(sc(STUDENT_COLUMNS)).limit(PAGE_CAP)]),
    sc("id", { count: "exact", head: true }).eq("role", "student"),
    sc("id", { count: "exact", head: true }).neq("role", "student"),
  ]);

  const seen = new Set<string>();
  const students: StudentRow[] = [];
  for (const part of rowsRes) {
    for (const row of ((part.data ?? []) as unknown as (StudentRow & { student_tracks?: unknown })[])) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      const { student_tracks: _join, ...clean } = row;
      void _join;
      students.push(clean as StudentRow);
      if (students.length >= PAGE_CAP) break;
    }
  }

  const joined = joinedRes.count ?? 0;
  const staff = staffRes.count ?? 0;

  const ids = students.map((s) => s.id);
  const [stRes, itRes] = await Promise.all([
    ids.length > 0
      ? svc
          .from("student_tracks")
          .select("id, student_id, track_slug, program_id, created_at")
          .in("student_id", ids)
          .in("track_slug", scope.programTrackSlugs)
          .order("created_at")
      : Promise.resolve({ data: [] }),
    ids.length > 0
      ? svc
          .from("instructor_tracks")
          .select("id, student_id, track_slug, program_id, created_at, role")
          .in("student_id", ids)
          .order("created_at")
      : Promise.resolve({ data: [] }),
  ]);

  return {
    mode,
    students,
    studentTracks: (stRes.data ?? []) as StudentTrackRow[],
    instructorTracks: (itRes.data ?? []) as InstructorTrackRow[],
    total: joined + staff,
    counts: { joined, staff },
  };
}

/**
 * Ids of every learner matching the filters, for "select all N matching" in
 * Bulk assign. Learners only (role student), capped at BULK_ID_CAP.
 */
export async function matchingStudentIds(
  svc: Svc,
  scope: PeopleScope,
  query: PeopleQuery,
): Promise<{ ids: string[]; truncated: boolean }> {
  const strayIds = await findStrays(svc, scope);
  const learnersOnly: PeopleQuery = { ...query, role: "student" };
  const { data } = await scoped(svc, scope, learnersOnly, strayIds, "id").limit(BULK_ID_CAP + 1);
  const ids = ((data ?? []) as { id: string }[]).map((r) => r.id);
  return { ids: ids.slice(0, BULK_ID_CAP), truncated: ids.length > BULK_ID_CAP };
}
