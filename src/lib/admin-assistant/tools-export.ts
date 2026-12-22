import { jsonSchema, tool } from "ai";
import { getProgramBySlug, getTrackBySlug } from "@/lib/programs";
import { LEARNER_NOTE, type AssistantContext, isLearner, pageAll, setTable, studentsByIds } from "./shared";

// Monthly user export: one row per learner per course for one program, in the
// column order program admins already use. Read-only, scoped to ctx.programs
// (the caller's admin programs), never to what the model names.

const MAX_EXPORT_ROWS = 50000;
const DEFAULT_ZONE = "America/New_York";
const ZONES: Record<string, string> = { forte: "America/Nassau" };

export const zoneFor = (programSlug: string) => ZONES[programSlug] ?? DEFAULT_ZONE;

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** "2026-12" in the program's time zone. */
export function monthOf(ts: string | null | undefined, zone: string): string | null {
  if (!ts) return null;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  const p = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit" }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}`;
}

/** Header label for the last column, e.g. "Active in Dec". */
export function activeHeader(month: string): string {
  const m = MONTH.exec(month);
  const name = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(Number(m?.[1] ?? 2000), Number(m?.[2] ?? 1) - 1, 1)));
  return `Active in ${name}`;
}

export const exportFileName = (programSlug: string, month: string) => `${programSlug}-users-${month}.csv`;

/** M/D/YYYY in the program's time zone; blank when there is no date. */
export function fmtDate(ts: string | null | undefined, zone: string): string {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "numeric", day: "numeric", year: "numeric" }).format(d);
}

const earliest = (xs: (string | null | undefined)[]) => xs.filter((x): x is string => !!x).sort()[0] ?? null;
const latest = (xs: (string | null | undefined)[]) => xs.filter((x): x is string => !!x).sort().at(-1) ?? null;

export type ExportStatus = "Completed" | "In progress" | "Not started";

export function statusOf(completed: boolean, hasActivity: boolean): ExportStatus {
  return completed ? "Completed" : hasActivity ? "In progress" : "Not started";
}

/** 100 when completed, else distinct weeks watched or completed over content weeks, capped at 100. */
export function progressPct(completed: boolean, weeksDone: number, contentWeeks: number): number {
  if (completed) return 100;
  if (contentWeeks <= 0) return 0;
  return Math.min(100, Math.round((100 * weeksDone) / contentWeeks));
}

export const EXPORT_COLUMNS = (month: string) => [
  "Course", "Name", "Email", "Enrolled", "First access", "Status", "Progress %", "Last active", "Completion date", "Certificate link", activeHeader(month),
];

type Enr = { student_id: string; track_slug: string; created_at: string | null };
type Wk = { user_id: string; track_slug: string; week_number: number; created_at: string | null; video_watched_at: string | null; completed_at: string | null };
type Att = { student_id: string; checked_in_at: string | null };
type Done = { student_id: string; track_slug: string; completed_at: string | null; certificate_id: string | null };

const pickProgram = (ctx: AssistantContext, q: string | undefined) => {
  if (!q) return ctx.programs.length === 1 ? ctx.programs[0] : null;
  const n = q.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return ctx.programs.find((p) => p.slug === q.toLowerCase() || p.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === n)
    ?? ctx.programs.find((p) => p.name.toLowerCase().includes(n) || n.includes(p.name.toLowerCase())) ?? null;
};

export function exportTools(ctx: AssistantContext) {
  return {
    monthly_user_export: tool({
      description:
        "Monthly user export for one program, as a downloadable CSV: one row per learner per course with enrolled date, first access, status, progress %, last active, completion date, certificate link and whether they were active in the month. Use for 'give me the monthly user export for <program> for <month>'. Only programs the person administers.",
      inputSchema: jsonSchema<{ program?: string; month?: string }>({
        type: "object", additionalProperties: false,
        properties: {
          program: { type: "string", description: "Program name or slug, e.g. 'Upskill Bahamas' or 'forte'. Omit when only one program is in scope." },
          month: { type: "string", description: "Month as YYYY-MM, e.g. 2026-12. Omit for the current month." },
        },
      }),
      execute: async ({ program, month }) => {
        ctx.toolsUsed.push("monthly_user_export");
        const names = ctx.programs.map((p) => p.name).join(", ");
        const prog = pickProgram(ctx, program);
        if (!prog) {
          return { error: program
            ? `I can only export programs you administer (${names}). "${program}" is not one of them, so I will not export it.`
            : `Which program? You can export: ${names}.` };
        }
        if (month && !MONTH.test(month)) return { error: `"${month}" is not a month. Use YYYY-MM, for example 2026-12.` };
        const zone = zoneFor(prog.slug);
        const asked = month ?? monthOf(new Date().toISOString(), zone)!;

        const cfg = getProgramBySlug(prog.slug);
        const enr = await pageAll<Enr>((f, t) => ctx.svc.from("student_tracks").select("student_id, track_slug, created_at").eq("program_id", prog.id).order("created_at").range(f, t), MAX_EXPORT_ROWS);
        if (enr.error) return { error: "Could not read enrollments." };
        const [wk, att, done, names2, content] = await Promise.all([
          pageAll<Wk>((f, t) => ctx.svc.from("week_progress").select("user_id, track_slug, week_number, created_at, video_watched_at, completed_at").eq("program_id", prog.id).range(f, t), MAX_EXPORT_ROWS),
          pageAll<Att>((f, t) => ctx.svc.from("attendance").select("student_id, checked_in_at").eq("program_id", prog.id).range(f, t), MAX_EXPORT_ROWS),
          pageAll<Done>((f, t) => ctx.svc.from("track_completions").select("student_id, track_slug, completed_at, certificate_id").eq("program_id", prog.id).range(f, t), MAX_EXPORT_ROWS),
          pageAll<{ track_slug: string; name: string | null; total_weeks: number | null }>((f, t) => ctx.svc.from("track_overrides").select("track_slug, name, total_weeks").eq("program_id", prog.id).range(f, t)),
          pageAll<{ track: string; week_number: number }>((f, t) => ctx.svc.from("session_content").select("track, week_number").eq("program_id", prog.id).range(f, t), MAX_EXPORT_ROWS),
        ]);
        if (wk.error || att.error || done.error || names2.error || content.error) return { error: "Could not read progress." };

        const studs = await studentsByIds(ctx, enr.rows.map((r) => r.student_id));
        const courseName = new Map(names2.rows.map((r) => [r.track_slug, r.name]));
        const cname = (s: string) => courseName.get(s) || getTrackBySlug(cfg, s)?.name || ctx.courses.find((c) => c.slug === s)?.name || s;
        // Content weeks: the TS track config when there is one, else weeks that have session content, else total_weeks.
        const dbWeeks = new Map<string, Set<number>>();
        for (const r of content.rows) (dbWeeks.get(r.track) ?? dbWeeks.set(r.track, new Set()).get(r.track)!).add(r.week_number);
        const totals = new Map(names2.rows.map((r) => [r.track_slug, r.total_weeks ?? 0]));
        const weeksIn = (s: string) => getTrackBySlug(cfg, s)?.weeks.length || dbWeeks.get(s)?.size || totals.get(s) || 0;

        const wkBy = new Map<string, Wk[]>();
        for (const r of wk.rows) (wkBy.get(`${r.user_id}|${r.track_slug}`) ?? wkBy.set(`${r.user_id}|${r.track_slug}`, []).get(`${r.user_id}|${r.track_slug}`)!).push(r);
        const attBy = new Map<string, string[]>();
        for (const r of att.rows) if (r.checked_in_at) (attBy.get(r.student_id) ?? attBy.set(r.student_id, []).get(r.student_id)!).push(r.checked_in_at);
        const doneBy = new Map<string, Done[]>();
        for (const r of done.rows) (doneBy.get(`${r.student_id}|${r.track_slug}`) ?? doneBy.set(`${r.student_id}|${r.track_slug}`, []).get(`${r.student_id}|${r.track_slug}`)!).push(r);

        const rows: (string | number)[][] = [];
        for (const e of enr.rows) {
          const s = studs.get(e.student_id);
          if (!isLearner(s)) continue;
          const key = `${e.student_id}|${e.track_slug}`;
          const w = wkBy.get(key) ?? [];
          const a = attBy.get(e.student_id) ?? [];
          const d = (doneBy.get(key) ?? []).sort((x, y) => String(x.completed_at ?? "").localeCompare(String(y.completed_at ?? "")))[0];
          const firstWeek = earliest(w.flatMap((r) => [r.created_at, r.video_watched_at]));
          const first = earliest([firstWeek, ...a]);
          const lastActive = latest([s.last_activity_at, s.last_seen_at, firstWeek]);
          const watched = new Set(w.filter((r) => r.video_watched_at || r.completed_at).map((r) => r.week_number)).size;
          const isDone = !!d;
          rows.push([
            cname(e.track_slug), `${s.first_name ?? ""} ${s.last_name ?? ""}`.trim(), s.email ?? "", fmtDate(e.created_at, zone), fmtDate(first, zone),
            statusOf(isDone, w.length > 0 || a.length > 0), progressPct(isDone, watched, weeksIn(e.track_slug)), fmtDate(lastActive, zone),
            fmtDate(d?.completed_at, zone), d?.certificate_id ? `https://${cfg.domain}/certificate/${d.certificate_id}` : "",
            monthOf(lastActive, zone) === asked ? "Yes" : "No",
          ]);
        }
        rows.sort((x, y) => String(x[0]).localeCompare(String(y[0])) || String(x[1]).localeCompare(String(y[1])));
        ctx.logAccess("assistant_monthly_user_export", rows.length);
        const file = exportFileName(prog.slug, asked);
        setTable(ctx, {
          title: file.replace(/\.csv$/, ""),
          columns: EXPORT_COLUMNS(asked),
          rows,
          counted: `One row per learner per course in ${prog.name} (${rows.length} rows).`,
          filters: [LEARNER_NOTE, `Active in the month means last active falls in ${asked} (${zone} time).`],
          window: null,
          extra: [
            "Dates are M/D/YYYY. Progress is weeks watched or completed over the course's content weeks, 100 once a certificate exists.",
          ],
        });
        ctx.table!.csvFile = file;
        ctx.table!.csvPlain = true;
        return { program: prog.name, month: asked, rows: rows.length, file, active: rows.filter((r) => r[10] === "Yes").length, completed: rows.filter((r) => r[5] === "Completed").length };
      },
    }),
  };
}
