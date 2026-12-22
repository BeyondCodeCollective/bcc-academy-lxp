import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionCard } from "./actions/run";
import type { WebActor } from "./actions/types";

// Shared plumbing for the Ask LXP tools.

export type AnswerTable = {
  title: string;
  columns: string[];
  rows: (string | number)[][];
  /** What was counted, the filters used and the date window. Shown under the table. */
  notes: string[];
  /** Download name and plain mode (no notes appended) for exports that must keep an exact file shape. */
  csvFile?: string;
  csvPlain?: boolean;
};
export type AnswerLink = { href: string; label: string };

export type ScopedProgram = { id: string; slug: string; name: string };

export type AssistantContext = {
  svc: SupabaseClient;
  /** Programs this caller may see. Resolved server-side from the host, never from the model. */
  programs: ScopedProgram[];
  programIds: string[];
  /** Courses in scope: slug and display name. */
  courses: { slug: string; name: string }[];
  table: AnswerTable | null;
  link: AnswerLink | null;
  toolsUsed: string[];
  /** Records learner-level reads in admin_access_log. */
  logAccess: (resource: string, rowCount: number) => void;
  /** The signed-in staff member. Absent in read-only contexts, which hides every propose tool. */
  actor?: WebActor;
  /** Confirm cards the propose tools stored this turn. Nothing has run yet. */
  cards?: ActionCard[];
};

export const MAX_ROWS = 5000;
const PAGE = 1000;

type PageResult = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;

/** Reads every page of a query (PostgREST caps one response at 1000 rows). */
export async function pageAll<T>(make: (from: number, to: number) => PageResult, max = MAX_ROWS): Promise<{ rows: T[]; capped: boolean; error: boolean }> {
  const rows: T[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await make(from, Math.min(from + PAGE, max) - 1);
    if (error) return { rows, capped: false, error: true };
    const got = (data ?? []) as T[];
    rows.push(...got);
    if (got.length < PAGE) return { rows, capped: false, error: false };
  }
  return { rows, capped: true, error: false };
}

export function chunk<T>(items: T[], size = 150): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export type StudentRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  zip: string | null;
  state: string | null;
  date_of_birth: string | null;
  role: string | null;
  is_test: boolean | null;
  is_staff: boolean | null;
  program_id: string | null;
  created_at: string | null;
  welcome_seen_at: string | null;
  last_seen_at: string | null;
  last_activity_at: string | null;
};

const STUDENT_COLS =
  "id, first_name, last_name, email, zip, state, date_of_birth, role, is_test, is_staff, program_id, created_at, welcome_seen_at, last_seen_at, last_activity_at";

export async function studentsByIds(ctx: AssistantContext, ids: string[]): Promise<Map<string, StudentRow>> {
  const out = new Map<string, StudentRow>();
  for (const part of chunk([...new Set(ids)])) {
    const { data } = await ctx.svc.from("students").select(STUDENT_COLS).in("id", part);
    for (const s of (data ?? []) as StudentRow[]) out.set(s.id, s);
  }
  return out;
}

/** Real learners only: staff and test accounts are never counted (same rule as the admin screens). */
export const isLearner = (s: StudentRow | undefined): s is StudentRow => !!s && !s.is_test && !s.is_staff;

export const fullName = (s: Pick<StudentRow, "first_name" | "last_name"> | undefined) =>
  [s?.first_name, s?.last_name].filter(Boolean).join(" ").trim() || "Unknown";

export type Window = { from?: string; to?: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function checkWindow(w: Window): string | null {
  for (const v of [w.from, w.to]) if (v && (!DATE.test(v) || Number.isNaN(Date.parse(v)))) return `"${v}" is not a date. Use YYYY-MM-DD.`;
  return null;
}

/** Start of the day, UTC, as the timestamp the queries compare against. */
export const startOf = (d: string) => `${d}T00:00:00Z`;

export function windowText(w: Window): string {
  if (w.from && w.to) return `Date window: ${w.from} (included) to ${w.to} (not included).`;
  if (w.from) return `Date window: from ${w.from} (included), no end date.`;
  if (w.to) return `Date window: up to ${w.to} (not included), no start date.`;
  return "Date window: all dates, none applied.";
}

export function inWindow(ts: string | null | undefined, w: Window): boolean {
  if (!ts) return false;
  if (w.from && ts < startOf(w.from)) return false;
  if (w.to && ts >= startOf(w.to)) return false;
  return true;
}

export const LEARNER_NOTE = "Staff and test accounts are left out.";

/** Names the scoped programs so every answer says whose data it is. */
export function scopeText(ctx: AssistantContext): string {
  return `Programs included: ${ctx.programs.map((p) => p.name).join(", ")}.`;
}

export type TableSpec = {
  title: string;
  columns: string[];
  rows: (string | number)[][];
  /** One line: exactly what each row counts. */
  counted: string;
  filters?: string[];
  window?: Window | null;
  extra?: string[];
};

/** Every table answer goes through here, so each one states what it counted, the filters and the window. */
export function setTable(ctx: AssistantContext, spec: TableSpec): AnswerTable {
  const notes = [
    `Counted: ${spec.counted}`,
    `Filters: ${[scopeText(ctx), ...(spec.filters ?? [])].join(" ")}`,
    spec.window === null ? "Date window: not applicable." : windowText(spec.window ?? {}),
    ...(spec.extra ?? []),
  ];
  ctx.table = { title: spec.title, columns: spec.columns, rows: spec.rows, notes };
  return ctx.table;
}

export const cappedNote = (n: number) => `Stopped at ${n} rows. Narrow the course or dates for the full list.`;

/** Matches the admin screens: course by slug or name. */
export function pickCourses(courses: { slug: string; name: string }[], q: string | undefined) {
  if (!q) return courses;
  const n = q.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return courses.filter((c) => {
    const slug = c.slug.toLowerCase().replace(/[^a-z0-9]+/g, " ");
    const name = c.name.toLowerCase().replace(/[^a-z0-9]+/g, " ");
    return slug.includes(n) || name.includes(n) || n.includes(name);
  });
}

export const dateOnly = (ts: string | null | undefined) => (ts ? ts.slice(0, 10) : "");

export type Db = SupabaseClient;
