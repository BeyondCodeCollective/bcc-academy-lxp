import type { createServiceClient } from "@/lib/supabase/server";
import type { Period } from "./period";
import {
  buildFlowRows,
  flowDatesFor,
  platformTrendsFromDaily,
  type FlowCounts,
  type PlatformFlowRow,
} from "./platform-trends";
import { loadLearners, signupsByMonthOf } from "./platform-stocks";

type Svc = ReturnType<typeof createServiceClient>;

const PAGE = 1000;
const MAX_ROWS = 250_000;
const DAY = 86_400_000;
/** Each night rewrites this many flow days, so a missed night heals itself and 7d trends work from the first run. */
export const FLOW_BACKFILL_DAYS = 14;

async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data } = await page(from, from + PAGE - 1);
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

/**
 * Nightly writer: the last FLOW_BACKFILL_DAYS UTC days of platform flows plus
 * the current signup curve. Same learner rule as the live page (role student,
 * not test, not staff). Throws on a failed write; the caller logs and carries on.
 */
export async function writePlatformFlowRollup(svc: Svc, snapshotDate: string) {
  const today = new Date(`${snapshotDate}T00:00:00Z`);
  const span: Period = { start: new Date(today.getTime() - FLOW_BACKFILL_DAYS * DAY), end: today };
  const lo = span.start.toISOString();
  const hi = span.end.toISOString();

  const learners = await loadLearners(svc);
  const learnerIds = new Set(learners.map((l) => l.id));
  const [videos, attend, submits, enrolls, completions] = await Promise.all([
    fetchAll<{ user_id: string; video_watched_at: string }>((f, t) => svc.from("week_progress").select("user_id, video_watched_at").gte("video_watched_at", lo).lt("video_watched_at", hi).range(f, t)),
    fetchAll<{ student_id: string; checked_in_at: string }>((f, t) => svc.from("attendance").select("student_id, checked_in_at").gte("checked_in_at", lo).lt("checked_in_at", hi).range(f, t)),
    fetchAll<{ student_id: string; submitted_at: string }>((f, t) => svc.from("submissions").select("student_id, submitted_at").gte("submitted_at", lo).lt("submitted_at", hi).range(f, t)),
    fetchAll<{ student_id: string; created_at: string }>((f, t) => svc.from("student_tracks").select("student_id, created_at").gte("created_at", lo).lt("created_at", hi).range(f, t)),
    fetchAll<{ student_id: string; completed_at: string }>((f, t) => svc.from("track_completions").select("student_id, completed_at").gte("completed_at", lo).lt("completed_at", hi).range(f, t)),
  ]);
  const rows = buildFlowRows(
    {
      videos: videos.map((r) => ({ id: r.user_id, at: r.video_watched_at })),
      attend: attend.map((r) => ({ id: r.student_id, at: r.checked_in_at })),
      submits: submits.map((r) => ({ id: r.student_id, at: r.submitted_at })),
      enrolls: enrolls.map((r) => ({ id: r.student_id, at: r.created_at })),
      completions: completions.map((r) => ({ id: r.student_id, at: r.completed_at })),
    },
    (id) => learnerIds.has(id),
    learners.length,
    flowDatesFor(span),
  );
  const flow = await svc.from("analytics_platform_flow_daily").upsert(rows, { onConflict: "flow_date" });
  if (flow.error) throw new Error(flow.error.message);

  const signups = signupsByMonthOf(learners).map((s) => ({ snapshot_date: snapshotDate, month: s.month, learners: s.count }));
  const del = await svc.from("analytics_signups_monthly").delete().eq("snapshot_date", snapshotDate);
  if (del.error) throw new Error(del.error.message);
  if (signups.length > 0) {
    const ins = await svc.from("analytics_signups_monthly").insert(signups);
    if (ins.error) throw new Error(ins.error.message);
  }
}

type Row = Record<string, unknown>;
type RangeQuery = {
  gte: (col: string, val: string) => RangeQuery;
  lt: (col: string, val: string) => RangeQuery;
  eq: (col: string, val: string) => RangeQuery;
  order: (col: string, o: { ascending: boolean }) => RangeQuery;
  limit: (n: number) => PromiseLike<{ data: Row[] | null; error: unknown }>;
};
type Client = { from: (table: string) => { select: (cols: string) => unknown } };
const q = (c: Client, table: string) => c.from(table).select("*") as unknown as RangeQuery;

/** Trend windows from the daily flow rows, or null (read live) when any day is missing or a read fails. */
export async function readPlatformTrends(
  client: Client,
  current: Period,
  previous: Period,
): Promise<{ current: FlowCounts; previous: FlowCounts } | null> {
  const { data, error } = await q(client, "analytics_platform_flow_daily")
    .gte("flow_date", previous.start.toISOString().slice(0, 10))
    .lt("flow_date", current.end.toISOString().slice(0, 10))
    .limit(1000);
  if (error || !data) return null;
  const rows: PlatformFlowRow[] = data.map((r) => ({
    flow_date: String(r.flow_date),
    learners: Number(r.learners ?? 0),
    active: Number(r.active ?? 0),
    lessons: Number(r.lessons ?? 0),
    attended: Number(r.attended ?? 0),
    submitted: Number(r.submitted ?? 0),
    enrollments: Number(r.enrollments ?? 0),
    certificates: Number(r.certificates ?? 0),
  }));
  return platformTrendsFromDaily(rows, current, previous);
}

/** The newest signup curve, or null when none exists, it is over 3 days old, or a read fails. */
export async function readSignupsRollup(
  client: Client,
  now: number,
): Promise<{ asOf: string; months: { month: string; count: number }[] } | null> {
  const latest = await q(client, "analytics_signups_monthly").order("snapshot_date", { ascending: false }).limit(1);
  const top = latest.data?.[0];
  if (latest.error || !top) return null;
  const asOf = String(top.snapshot_date);
  if (now - Date.parse(asOf) > 3 * DAY) return null;
  const { data, error } = await q(client, "analytics_signups_monthly").eq("snapshot_date", asOf).order("month", { ascending: true }).limit(100);
  if (error || !data || data.length === 0) return null;
  return { asOf, months: data.map((r) => ({ month: String(r.month), count: Number(r.learners ?? 0) })) };
}
