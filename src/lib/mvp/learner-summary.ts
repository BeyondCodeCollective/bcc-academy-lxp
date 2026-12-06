import "server-only";
import { getMvpStartSlots } from "./start-sessions";
import type { createServiceClient } from "@/lib/supabase/server";
import { getHomeProgramForTrack } from "@/lib/programs";
import { calculateMvpSessionsRemaining } from "./sessions-remaining";
import { buildMvpSchedule, type MvpScheduleInput } from "./schedule";
import type { MvpSessionSlot } from "./milestones";
import type { MvpSessionDelivery } from "./course-performance";

type Learner = { id: string; enrollments: { programId: string; courseSlug: string }[] };
type Db = ReturnType<typeof createServiceClient>;
const overrideColumns = "id, start_date, total_weeks, sessions_per_week, unit_label, last_session_day_offset, week_summaries, self_paced";

const PAGE = 500;

// Cursor-paginated read; a failure or a stalled cursor throws so it never looks like zero rows.
async function readPages<T extends { id: string }>(build: (cursor: string | null) => PromiseLike<{ data: T[] | null; error: unknown }>, failure: string, stalled: string) {
  const rows: T[] = [];
  let cursor: string | null = null;
  while (true) {
    const { data, error } = await build(cursor);
    if (error || !Array.isArray(data)) throw new Error(failure);
    if (!data.length) break;
    const next: unknown = data[data.length - 1].id;
    if (typeof next !== "string" || !next || (cursor !== null && next <= cursor)) throw new Error(stalled);
    rows.push(...data);
    cursor = next;
  }
  return rows;
}

// One read for every offering's schedule override. Duplicates for one program and
// course stay ambiguous, exactly as the old per-course lookup treated them.
async function loadOverrides(db: Db, programIds: string[], slugs: string[]) {
  const byKey = new Map<string, { id: string; start_date: string | null; total_weeks: number | null; sessions_per_week: number | null; unit_label: string | null; last_session_day_offset: number | null; week_summaries: { week: number; date?: string; label?: string }[] | null; self_paced: boolean | null }[]>();
  if (!programIds.length) return byKey;
  const rows = await readPages(cursor => {
    let query = db.from("track_overrides").select(`${overrideColumns}, program_id, track_slug`)
      .in("program_id", programIds).in("track_slug", slugs).order("id").limit(PAGE);
    if (cursor) query = query.gt("id", cursor);
    return query;
  }, "Unable to verify learner session schedule.", "Learner session schedule pagination did not advance.");
  for (const row of rows as unknown as Array<{ id: string; program_id: string; track_slug: string }>) {
    if (typeof row.id !== "string" || !row.id) throw new Error("Invalid learner session schedule.");
    const key = JSON.stringify([row.program_id, row.track_slug]);
    byKey.set(key, [...(byKey.get(key) ?? []), row as never]);
  }
  return byKey;
}

async function loadDeliveryBatch(db: Db, pairs: { ownerId: string; courseSlug: string }[]) {
  const byKey = new Map<string, MvpSessionDelivery[]>();
  for (const pair of pairs) byKey.set(JSON.stringify([pair.ownerId, pair.courseSlug]), []);
  if (!pairs.length) return byKey;
  const owners = [...new Set(pairs.map(pair => pair.ownerId))];
  const slugs = [...new Set(pairs.map(pair => pair.courseSlug))];
  const rows = await readPages(cursor => {
    let query = db.from("session_content").select("id, program_id, track, week_number, status, status_2, status_3")
      .in("program_id", owners).in("track", slugs).order("id").limit(PAGE);
    if (cursor) query = query.gt("id", cursor);
    return query;
  }, "Unable to verify delivered learner sessions.", "Learner session pagination did not advance.");
  for (const { program_id, track, ...row } of rows as unknown as Array<{ program_id: string; track: string; id: string } & MvpSessionDelivery>) {
    const list = byKey.get(JSON.stringify([program_id, track]));
    if (list) list.push(row as MvpSessionDelivery);
  }
  return byKey;
}

// Internal only: matching must be the complete authorized and filtered roster,
// before sorting/pagination. Count session opportunities once per program/course,
// never once per learner. Current cohort links do not establish a cohort schedule.
export async function loadLearnerSessionContext(db: Db, matching: readonly Learner[], asOf = new Date()) {
  const heldByOffering = new Map<string, { slots: MvpSessionSlot[] | null; startSlots: MvpSessionSlot[] | null; reason: string | null; sessionsHeld: number | null }>();
  const offerings = new Map(matching.flatMap(learner => learner.enrollments.map(enrollment =>
    [JSON.stringify([enrollment.programId, enrollment.courseSlug]), enrollment] as const)));
  // Schedule ownership, overrides and delivery are read once for every offering,
  // never once per course, then resolved in memory with the same owner rules.
  const list = [...offerings.values()];
  const homeSlugs = [...new Set(list.flatMap(({ courseSlug }) => { const home = getHomeProgramForTrack(courseSlug); return home ? [home.slug] : []; }))];
  const ownerBySlug = new Map<string, string>();
  if (homeSlugs.length) {
    const owners = await readPages(cursor => {
      let query = db.from("programs").select("id, slug").in("slug", homeSlugs).order("id").limit(PAGE);
      if (cursor) query = query.gt("id", cursor);
      return query;
    }, "Unable to resolve learner schedule ownership.", "Unable to resolve learner schedule ownership.");
    for (const row of owners) if (typeof row.id === "string") ownerBySlug.set(row.slug, row.id);
  }
  const ownerIdFor = ({ programId, courseSlug }: { programId: string; courseSlug: string }) => {
    const home = getHomeProgramForTrack(courseSlug);
    if (!home) return programId;
    const owner = ownerBySlug.get(home.slug);
    if (!owner) throw new Error("Unable to resolve learner schedule ownership.");
    return owner;
  };
  const overrides = await loadOverrides(db,
    [...new Set(list.flatMap(offering => [ownerIdFor(offering), offering.programId]))],
    [...new Set(list.map(offering => offering.courseSlug))]);
  const overrideAt = (programId: string, courseSlug: string) => {
    const rows = overrides.get(JSON.stringify([programId, courseSlug])) ?? [];
    if (rows.length > 1) throw new Error("Ambiguous learner session schedule.");
    return rows[0] ?? null;
  };
  const resolved = list.map(offering => {
    let ownerId = ownerIdFor(offering);
    let override = overrideAt(ownerId, offering.courseSlug);
    if (!override && ownerId !== offering.programId) {
      override = overrideAt(offering.programId, offering.courseSlug);
      if (override) ownerId = offering.programId;
    }
    return { ...offering, ownerId, override };
  });
  const deliveryByOwner = await loadDeliveryBatch(db, resolved.map(({ ownerId, courseSlug }) => ({ ownerId, courseSlug })));
  for (const { programId, courseSlug, ownerId, override } of resolved) {
    const home = getHomeProgramForTrack(courseSlug);
    const base = home?.tracks.find(track => track.slug === courseSlug);
    const startDate = override?.start_date ?? base?.startDate;
    const totalWeeks = override?.total_weeks ?? base?.totalWeeks;
    const sessionsPerWeek = override?.sessions_per_week ?? base?.sessionsPerWeek;
    // Builder courses leave the offset unset; the platform reads that as 0 (programs/server.ts).
    const lastSessionDayOffset = override?.last_session_day_offset ?? base?.lastSessionDayOffset ?? 0;
    const track: MvpScheduleInput["track"] = startDate && totalWeeks != null && sessionsPerWeek != null && lastSessionDayOffset != null ? {
      slug: courseSlug, name: courseSlug, shortName: courseSlug, startDate, totalWeeks, sessionsPerWeek, lastSessionDayOffset,
      startDateTbd: override?.start_date ? false : base?.startDateTbd,
      unitLabel: override?.unit_label ?? base?.unitLabel,
      weekSummaries: override?.week_summaries ?? base?.weekSummaries ?? [],
      selfPaced: override?.self_paced ?? base?.selfPaced,
    } : null;
    const delivery = deliveryByOwner.get(JSON.stringify([ownerId, courseSlug])) ?? [];
    const result = calculateMvpSessionsRemaining(track, delivery, asOf);
    const confirmed = delivery.flatMap(row => [row.status, row.status_2, row.status_3].flatMap((status, index) =>
      status === "completed" ? [{ weekNumber: row.week_number, sessionNumber: index + 1, label: `Session ${row.week_number}.${index + 1}` }] : []));
    const schedule = buildMvpSchedule({ track, asOf, verifiedStartSessions: getMvpStartSlots(track), confirmedHeldSessions: confirmed });
    const slots = result.delivered === null ? null : schedule.heldRequiredSessions;
    heldByOffering.set(JSON.stringify([programId, courseSlug]), { slots, startSlots: schedule.startSessions, reason: result.unavailableReason, sessionsHeld: result.delivered });
  }
  return { heldByOffering, summary: summarizeLearnerSessionContext(matching, heldByOffering, asOf) };
}

// Reuse this request's authorized offering context after status filtering.
// Missing context is unknown, never zero; each remaining offering counts once.
export function summarizeLearnerSessionContext(matching: readonly Learner[],
  heldByOffering: ReadonlyMap<string, { sessionsHeld: number | null; reason: string | null }>, asOf: Date) {
  const keys = new Set(matching.flatMap(learner => learner.enrollments.map(e => JSON.stringify([e.programId, e.courseSlug]))));
  let sessionsHeld = 0;
  const reasons = new Set<string>();
  for (const key of keys) {
    const offering = heldByOffering.get(key);
    if (!offering || offering.sessionsHeld === null) reasons.add(offering?.reason ?? "Verified session delivery is unavailable.");
    else sessionsHeld += offering.sessionsHeld;
  }
  return {
    totalEnrolled: new Set(matching.map(learner => learner.id)).size,
    sessionsHeld: reasons.size ? null : sessionsHeld,
    sessionsHeldUnavailableReason: reasons.size ? [...reasons].join(" ") : null,
    asOf: asOf.toISOString(),
  };
}

export async function loadLearnerSummary(db: Db, matching: readonly Learner[], asOf = new Date()) {
  return (await loadLearnerSessionContext(db, matching, asOf)).summary;
}
