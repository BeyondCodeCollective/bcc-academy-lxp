import { jsonSchema, tool } from "ai";
import { isParticipantCodedSurvey, withParticipantCode } from "@/lib/surveys/participant-code";
import {
  LEARNER_NOTE, MAX_ROWS, type AssistantContext, cappedNote, checkWindow, dateOnly, fullName, isLearner, pageAll,
  pickCourses, setTable, startOf, studentsByIds, type Window,
} from "./shared";

// Survey results. Same rules as Admin > Surveys (Insights): signed-in answers
// must be complete and from real learners, public answers exclude withdrawn
// ones, and a public answer is dropped when the same email answered the same
// survey signed in (a "claimed twin"), so the counts here match that screen.

const win = (from?: string, to?: string): Window => ({ from, to });

type AuthRow = { survey_type: string; student_id: string; completed_at: string | null; program_id: string | null; responses?: Record<string, unknown> | null; participant_code?: string | null };
type PubRow = { survey_type: string; email: string | null; full_name?: string | null; completed_at: string | null; program_id: string | null; responses?: Record<string, unknown> | null };

async function loadSurveyRows(ctx: AssistantContext, w: Window, withAnswers: boolean, typeFilter?: string[]) {
  const authCols = withAnswers ? "survey_type, student_id, completed_at, program_id, responses, participant_code" : "survey_type, student_id, completed_at, program_id";
  const pubCols = withAnswers ? "survey_type, email, full_name, completed_at, program_id, responses" : "survey_type, email, completed_at, program_id";
  const [auth, pub] = await Promise.all([
    pageAll<AuthRow>((f, t) => {
      let q = ctx.svc.from("survey_responses").select(authCols).in("program_id", ctx.programIds).not("completed_at", "is", null);
      if (typeFilter) q = q.in("survey_type", typeFilter);
      if (w.from) q = q.gte("completed_at", startOf(w.from));
      if (w.to) q = q.lt("completed_at", startOf(w.to));
      return q.range(f, t);
    }),
    pageAll<PubRow>((f, t) => {
      let q = ctx.svc.from("public_survey_responses").select(pubCols).in("program_id", ctx.programIds).is("withdrawn_at", null);
      if (typeFilter) q = q.in("survey_type", typeFilter);
      if (w.from) q = q.gte("completed_at", startOf(w.from));
      if (w.to) q = q.lt("completed_at", startOf(w.to));
      return q.range(f, t);
    }),
  ]);
  if (auth.error || pub.error) return null;
  const studs = await studentsByIds(ctx, auth.rows.map((r) => r.student_id));
  const authKept = auth.rows.filter((r) => {
    const s = studs.get(r.student_id);
    return isLearner(s) && s.role === "student";
  });
  const authKeys = new Set(authKept.map((r) => `${(studs.get(r.student_id)?.email ?? "").toLowerCase()}::${r.survey_type}`));
  const pubKept = pub.rows.filter((r) => !r.email || !authKeys.has(`${r.email.toLowerCase()}::${r.survey_type}`));
  return { authKept, pubKept, studs, capped: auth.capped || pub.capped };
}

export function surveyTools(ctx: AssistantContext) {
  const programName = new Map(ctx.programs.map((p) => [p.id, p.name]));
  return {
    survey_response_counts: tool({
      description:
        "How many people answered each survey (pre, post, exit, pulse, intake, application), per survey and program. Matches the Surveys screen in the admin. Use for 'how many filled out the pre-survey', 'did the post survey come in', pre vs post response counts. Pass `survey` words to narrow; omit it to list every survey with answers.",
      inputSchema: jsonSchema<{ survey?: string; from?: string; to?: string }>({
        type: "object", additionalProperties: false,
        properties: {
          survey: { type: "string", description: "Words from the survey name or id, e.g. 'pre', 'hfs', 'mass post'. Omit for all." },
          from: { type: "string", description: "Start date, YYYY-MM-DD, inclusive." },
          to: { type: "string", description: "End date, YYYY-MM-DD, exclusive." },
        },
      }),
      execute: async ({ survey, from, to }) => {
        ctx.toolsUsed.push("survey_response_counts");
        const w = win(from, to);
        const bad = checkWindow(w);
        if (bad) return { error: bad };
        const data = await loadSurveyRows(ctx, w, false);
        if (!data) return { error: "Could not read survey responses." };
        const words = (survey ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
        const match = (t: string) => words.every((x) => t.toLowerCase().includes(x));
        const tally = new Map<string, { type: string; program: string; auth: number; pub: number }>();
        const add = (type: string, pid: string | null, key: "auth" | "pub") => {
          if (!match(type)) return;
          const program = (pid && programName.get(pid)) || "Unknown program";
          const k = `${type}::${program}`;
          const cur = tally.get(k) ?? { type, program, auth: 0, pub: 0 };
          cur[key] += 1;
          tally.set(k, cur);
        };
        for (const r of data.authKept) add(r.survey_type, r.program_id, "auth");
        for (const r of data.pubKept) add(r.survey_type, r.program_id, "pub");
        const rows = [...tally.values()].sort((a, b) => b.auth + b.pub - (a.auth + a.pub)).map((t) => [t.type, t.program, t.auth, t.pub, t.auth + t.pub] as (string | number)[]);
        setTable(ctx, {
          title: "Survey responses",
          columns: ["Survey", "Program", "Signed in", "Public link", "Total"],
          rows,
          counted: "Completed responses, one per submission. Signed in = from a learner account. Public link = from someone without an account. A public answer is not counted again when the same email answered signed in.",
          filters: [LEARNER_NOTE, "Withdrawn public answers and unfinished drafts are left out.", survey ? `Survey name contains: ${survey}.` : "All surveys."],
          window: w,
          extra: [...(data.capped ? [cappedNote(MAX_ROWS)] : []), "Same rules as the Surveys screen. The screen may group some surveys by course, so one survey can appear split there."],
        });
        return { surveys: rows.length, rows: rows.slice(0, 40) };
      },
    }),

    survey_responses_export: tool({
      description:
        "The actual answers for one survey, one row per response, ready to download as CSV. Names and emails are replaced by participant codes for surveys that are anonymous. Use for 'send me the pre-survey results' or 'export the exit survey'. Pass words that identify exactly one survey; if several match, the tool lists them.",
      inputSchema: jsonSchema<{ survey: string; from?: string; to?: string }>({
        type: "object", additionalProperties: false, required: ["survey"],
        properties: {
          survey: { type: "string", description: "Words from the survey id, e.g. 'hfs pre', 'mass fall 2026 post'." },
          from: { type: "string", description: "Start date, YYYY-MM-DD, inclusive." },
          to: { type: "string", description: "End date, YYYY-MM-DD, exclusive." },
        },
      }),
      execute: async ({ survey, from, to }) => {
        ctx.toolsUsed.push("survey_responses_export");
        const w = win(from, to);
        const bad = checkWindow(w);
        if (bad) return { error: bad };
        const all = await loadSurveyRows(ctx, w, false);
        if (!all) return { error: "Could not read survey responses." };
        const words = survey.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
        const types = [...new Set([...all.authKept, ...all.pubKept].map((r) => r.survey_type))].filter((t) => words.every((x) => t.toLowerCase().includes(x)));
        const exact = types.find((t) => t.toLowerCase() === survey.toLowerCase().trim());
        const picked = exact ? [exact] : types;
        if (picked.length === 0) return { error: `No survey with answers matches "${survey}" in this program and window.` };
        if (picked.length > 1) return { error: "More than one survey matches. Ask which one.", matches: picked.slice(0, 15) };
        const type = picked[0];
        const data = await loadSurveyRows(ctx, w, true, [type]);
        if (!data) return { error: "Could not read survey responses." };
        const coded = isParticipantCodedSurvey(type);
        type Out = { when: string | null; source: string; who: string; email: string; program: string; answers: Record<string, unknown> };
        const out: Out[] = [];
        for (const r of data.authKept) {
          const s = data.studs.get(r.student_id);
          const base = { full_name: fullName(s), email: s?.email ?? "", responses: r.responses ?? {} };
          const v = coded ? withParticipantCode(base, r.participant_code ?? null) : base;
          out.push({ when: r.completed_at, source: "Signed in", who: v.full_name, email: v.email, program: programName.get(r.program_id ?? "") ?? "", answers: v.responses });
        }
        for (const r of data.pubKept) {
          const base = { full_name: r.full_name ?? "", email: r.email ?? "", responses: r.responses ?? {} };
          // A public response has no student, so no code: never show the person on a coded survey.
          const v = coded ? { full_name: "Anonymous", email: "", responses: withParticipantCode(base, null).responses } : base;
          out.push({ when: r.completed_at, source: "Public link", who: v.full_name, email: v.email, program: programName.get(r.program_id ?? "") ?? "", answers: v.responses });
        }
        out.sort((a, b) => (b.when ?? "").localeCompare(a.when ?? ""));
        const shown = out.slice(0, MAX_ROWS);
        const keys: string[] = [];
        for (const o of shown) for (const k of Object.keys(o.answers)) if (!keys.includes(k) && keys.length < 60) keys.push(k);
        const cell = (v: unknown): string | number => {
          if (v === null || v === undefined) return "";
          if (typeof v === "number") return v;
          const s = Array.isArray(v) ? v.map(String).join("; ") : typeof v === "object" ? JSON.stringify(v) : String(v);
          return s.length > 500 ? `${s.slice(0, 497)}...` : s;
        };
        const rows = shown.map((o) => [dateOnly(o.when), o.source, o.who, o.email, o.program, ...keys.map((k) => cell(o.answers[k]))]);
        ctx.logAccess("assistant_survey_export", rows.length);
        setTable(ctx, {
          title: `${type}: responses`,
          columns: ["Date", "Source", coded ? "Participant" : "Name", "Email", "Program", ...keys],
          rows,
          counted: `Completed responses to ${type}, one row each (${out.length} responses). Signed in and public-link answers are both included.`,
          filters: [LEARNER_NOTE, "Withdrawn public answers are left out.", coded ? "This survey is anonymous: names and emails are replaced by participant codes." : "Names and emails are included."],
          window: w,
          extra: [...(out.length > shown.length ? [cappedNote(MAX_ROWS)] : []), keys.length === 60 ? "Showing the first 60 questions." : "All questions are included. Long answers are cut at 500 characters."],
        });
        return { survey: type, responses: out.length, questions: keys.length };
      },
    }),

    session_pulse_results: tool({
      description:
        "End-of-session pulse results per course and week: how many answered and the average understanding and application score (1 to 5). Anonymous. Use for 'how did session X go', 'end of session responses'.",
      inputSchema: jsonSchema<{ course?: string; from?: string; to?: string }>({
        type: "object", additionalProperties: false,
        properties: {
          course: { type: "string", description: "Course name or slug. Omit for every course." },
          from: { type: "string", description: "Start date, YYYY-MM-DD, inclusive." },
          to: { type: "string", description: "End date, YYYY-MM-DD, exclusive." },
        },
      }),
      execute: async ({ course, from, to }) => {
        ctx.toolsUsed.push("session_pulse_results");
        const w = win(from, to);
        const bad = checkWindow(w);
        if (bad) return { error: bad };
        const matched = pickCourses(ctx.courses, course);
        if (matched.length === 0) return { error: `No course matches "${course}" in this program.` };
        const got = await pageAll<{ student_id: string; track_slug: string; week_number: number | null; session_number: number | null; understanding: number | null; application: number | null }>((f, t) => {
          let q = ctx.svc.from("session_exit_surveys").select("student_id, track_slug, week_number, session_number, understanding, application").in("program_id", ctx.programIds).in("track_slug", matched.map((c) => c.slug));
          if (from) q = q.gte("created_at", startOf(from));
          if (to) q = q.lt("created_at", startOf(to));
          return q.range(f, t);
        });
        if (got.error) return { error: "Could not read pulse results." };
        const studs = await studentsByIds(ctx, got.rows.map((r) => r.student_id));
        const real = got.rows.filter((r) => isLearner(studs.get(r.student_id)));
        const name = new Map(ctx.courses.map((c) => [c.slug, c.name]));
        const groups = new Map<string, { c: string; wk: number; s: number; n: number; u: number[]; a: number[] }>();
        for (const r of real) {
          const k = `${r.track_slug}|${r.week_number}|${r.session_number}`;
          const g = groups.get(k) ?? { c: name.get(r.track_slug) ?? r.track_slug, wk: r.week_number ?? 0, s: r.session_number ?? 0, n: 0, u: [], a: [] };
          g.n += 1;
          if (r.understanding != null) g.u.push(r.understanding);
          if (r.application != null) g.a.push(r.application);
          groups.set(k, g);
        }
        const avg = (x: number[]) => (x.length ? Math.round((x.reduce((p, c) => p + c, 0) / x.length) * 10) / 10 : "n/a");
        const rows = [...groups.values()].sort((a, b) => a.c.localeCompare(b.c) || a.wk - b.wk || a.s - b.s).map((g) => [g.c, g.wk, g.s, g.n, avg(g.u), avg(g.a)] as (string | number)[]);
        setTable(ctx, {
          title: "End-of-session pulse",
          columns: ["Course", "Week", "Session", "Answers", "Avg understanding", "Avg application"],
          rows,
          counted: "End-of-session pulse answers, one per learner per session, averaged on the 1 to 5 scale. No names are shown.",
          filters: [LEARNER_NOTE, `Courses: ${matched.length === ctx.courses.length ? "all in this program" : matched.map((c) => c.name).join(", ")}.`],
          window: w,
        });
        return { sessions: rows.length, rows: rows.slice(0, 20) };
      },
    }),
  };
}
