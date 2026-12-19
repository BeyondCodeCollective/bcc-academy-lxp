import { jsonSchema, tool } from "ai";
import { lookupZips, placeFor, zip5 } from "@/lib/zip-to-city";
import {
  LEARNER_NOTE, MAX_ROWS, type AssistantContext, cappedNote, checkWindow, chunk, dateOnly, fullName, inWindow,
  isLearner, pageAll, pickCourses, setTable, startOf, studentsByIds, type StudentRow, type Window,
} from "./shared";

// Learner counts and lists: enrollment, location and age, headcounts,
// progress, attendance, certificates. Read-only, scoped to ctx.courses.

const win = (from?: string, to?: string): Window => ({ from, to });
const courseProp = { type: "string", description: "Course name or slug, e.g. 'Code Along'. Omit for every course in this program." } as const;
const fromProp = { type: "string", description: "Start date, YYYY-MM-DD, inclusive." } as const;
const toProp = { type: "string", description: "End date, YYYY-MM-DD, exclusive." } as const;

function badCourse(ctx: AssistantContext, course: string | undefined) {
  const matched = pickCourses(ctx.courses, course);
  return { matched, error: matched.length === 0 ? `No course matches "${course}" in this program.` : null };
}

type Enrollment = { student_id: string; track_slug: string; created_at: string | null };

async function enrollments(ctx: AssistantContext, slugs: string[]) {
  return pageAll<Enrollment>((f, t) =>
    ctx.svc.from("student_tracks").select("student_id, track_slug, created_at").in("track_slug", slugs).order("created_at").range(f, t),
  );
}

export function ageBand(dob: string | null | undefined, now = new Date()): string {
  if (!dob) return "Unknown";
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return "Unknown";
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  if (now.getUTCMonth() < d.getUTCMonth() || (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate())) age -= 1;
  if (age < 0 || age > 110) return "Unknown";
  if (age < 18) return "Under 18";
  if (age < 25) return "18 to 24";
  if (age < 35) return "25 to 34";
  if (age < 45) return "35 to 44";
  if (age < 55) return "45 to 54";
  return "55 and over";
}
const ageOf = (dob: string | null | undefined, now = new Date()) => {
  const d = dob ? new Date(dob) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  let a = now.getUTCFullYear() - d.getUTCFullYear();
  if (now.getUTCMonth() < d.getUTCMonth() || (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate())) a -= 1;
  return a;
};

export function learnerTools(ctx: AssistantContext) {
  return {
    completions_by_city: tool({
      description:
        "Count learners who finished (were issued a certificate for) a course, grouped by city. City comes from each learner's ZIP code. Use for questions like 'how many finished X this month, by city'.",
      inputSchema: jsonSchema<{ course?: string; from?: string; to?: string }>({
        type: "object", additionalProperties: false,
        properties: { course: courseProp, from: fromProp, to: toProp },
      }),
      execute: async ({ course, from, to }) => {
        ctx.toolsUsed.push("completions_by_city");
        const bad = checkWindow(win(from, to));
        if (bad) return { error: bad };
        const { matched, error } = badCourse(ctx, course);
        if (error) return { error };
        const got = await pageAll<{ student_id: string }>((f, t) => {
          let q = ctx.svc.from("track_completions").select("student_id").in("track_slug", matched.map((c) => c.slug));
          if (from) q = q.gte("completed_at", startOf(from));
          if (to) q = q.lt("completed_at", startOf(to));
          return q.range(f, t);
        });
        if (got.error) return { error: "Could not read completions." };
        const ids = [...new Set(got.rows.map((r) => r.student_id))];
        if (ids.length === 0) return { total: 0, note: "Nobody finished in that range." };
        const studs = await studentsByIds(ctx, ids);
        const people = ids.map((i) => studs.get(i)).filter(isLearner);
        const places = await lookupZips(people.map((p) => p.zip));
        const byCity = new Map<string, number>();
        for (const p of people) {
          const { city, state } = placeFor(places, p.zip);
          const key = city ? `${city}, ${state}` : "Unknown ZIP";
          byCity.set(key, (byCity.get(key) ?? 0) + 1);
        }
        const rows = [...byCity.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
        setTable(ctx, {
          title: `${matched.length === 1 ? matched[0].name : "Courses"}: finished by city`,
          columns: ["City", "Finished"],
          rows,
          counted: "People who have a certificate on record (one per person, even if they finished two courses), by the city of the ZIP on their profile.",
          filters: [`Courses: ${matched.map((c) => c.name).join(", ")}.`, LEARNER_NOTE, "A blank or invalid ZIP shows as Unknown ZIP."],
          window: win(from, to),
        });
        return { total: people.length, cities: rows.length, top: rows.slice(0, 3) };
      },
    }),

    enrollment_by_course: tool({
      description:
        "Count enrolled learners per course in this program (people on the roster). Use for 'how many learners are in each course' and roster sizes. Optional dates filter by when people were enrolled.",
      inputSchema: jsonSchema<{ course?: string; from?: string; to?: string }>({
        type: "object", additionalProperties: false,
        properties: { course: courseProp, from: fromProp, to: toProp },
      }),
      execute: async ({ course, from, to }) => {
        ctx.toolsUsed.push("enrollment_by_course");
        const bad = checkWindow(win(from, to));
        if (bad) return { error: bad };
        const { matched, error } = badCourse(ctx, course);
        if (error) return { error };
        const got = await enrollments(ctx, matched.map((c) => c.slug));
        if (got.error) return { error: "Could not read enrollments." };
        const inRange = got.rows.filter((r) => (!from && !to) || inWindow(r.created_at, win(from, to)));
        const studs = await studentsByIds(ctx, inRange.map((r) => r.student_id));
        const real = inRange.filter((r) => isLearner(studs.get(r.student_id)));
        const per = new Map<string, Set<string>>();
        for (const r of real) (per.get(r.track_slug) ?? per.set(r.track_slug, new Set()).get(r.track_slug)!).add(r.student_id);
        const name = new Map(ctx.courses.map((c) => [c.slug, c.name]));
        const rows = [...per.entries()].map(([s, set]) => [name.get(s) ?? s, set.size] as [string, number]).sort((a, b) => b[1] - a[1]);
        const unique = new Set(real.map((r) => r.student_id)).size;
        setTable(ctx, {
          title: "Enrolled learners by course",
          columns: ["Course", "Enrolled"],
          rows,
          counted: `People on each course roster. ${unique} different people in total, so anyone in two courses is counted in each row but once in that total.`,
          filters: [LEARNER_NOTE, `Courses: ${matched.length === ctx.courses.length ? "all in this program" : matched.map((c) => c.name).join(", ")}.`],
          window: from || to ? win(from, to) : null,
          extra: [from || to ? "The window is the date each person was enrolled." : "Everyone currently enrolled, whatever the enrollment date."],
        });
        return { courses: rows.length, uniquePeople: unique, top: rows.slice(0, 3) };
      },
    }),

    course_headcounts: tool({
      description:
        "Sign-up and headcount funnel per course: signed up (landing page, invite, Eventbrite or invite list), has an account, on the roster, attended at least one session, finished. Use for 'how many sign-ups on X', 'how many so far', 'sign-ups vs roster'.",
      inputSchema: jsonSchema<{ course?: string }>({ type: "object", additionalProperties: false, properties: { course: courseProp } }),
      execute: async ({ course }) => {
        ctx.toolsUsed.push("course_headcounts");
        const { matched, error } = badCourse(ctx, course);
        if (error) return { error };
        const slugs = matched.map((c) => c.slug);
        const [landing, invites, eb, allow, enr, att, done] = await Promise.all([
          pageAll<{ email: string; track_slug: string | null }>((f, t) => ctx.svc.from("landing_signups").select("email, track_slug").in("track_slug", slugs).range(f, t)),
          pageAll<{ email: string; track_slug: string | null }>((f, t) => ctx.svc.from("invites").select("email, track_slug").in("track_slug", slugs).range(f, t)),
          pageAll<{ email: string; track_slug: string | null }>((f, t) => ctx.svc.from("eventbrite_orders").select("email, track_slug").in("track_slug", slugs).range(f, t)),
          pageAll<{ email: string; track_slug: string | null }>((f, t) => ctx.svc.from("allowed_signup_emails").select("email, track_slug").in("track_slug", slugs).range(f, t)),
          enrollments(ctx, slugs),
          pageAll<{ student_id: string; track: string }>((f, t) => ctx.svc.from("attendance").select("student_id, track").in("track", slugs).range(f, t)),
          pageAll<{ student_id: string; track_slug: string }>((f, t) => ctx.svc.from("track_completions").select("student_id, track_slug").in("track_slug", slugs).range(f, t)),
        ]);
        if ([landing, invites, allow, enr, att, done].some((r) => r.error)) return { error: "Could not read sign-ups." };
        const studs = await studentsByIds(ctx, [...enr.rows, ...att.rows, ...done.rows].map((r) => r.student_id));
        const real = (id: string) => isLearner(studs.get(id));
        const accountEmails = new Set([...studs.values()].filter(isLearner).map((s) => (s.email ?? "").toLowerCase()));
        const rows = matched.map((c) => {
          const signed = new Set<string>();
          for (const set of [landing.rows, invites.rows, eb.error ? [] : eb.rows, allow.rows]) {
            for (const r of set) if (r.track_slug === c.slug && r.email) signed.add(r.email.toLowerCase());
          }
          const rosterIds = new Set(enr.rows.filter((r) => r.track_slug === c.slug && real(r.student_id)).map((r) => r.student_id));
          const rosterEmails = [...rosterIds].map((i) => (studs.get(i)?.email ?? "").toLowerCase());
          for (const e of rosterEmails) signed.add(e);
          const hasAccount = [...signed].filter((e) => accountEmails.has(e)).length;
          const attended = new Set(att.rows.filter((r) => r.track === c.slug && real(r.student_id)).map((r) => r.student_id)).size;
          const finished = new Set(done.rows.filter((r) => r.track_slug === c.slug && real(r.student_id)).map((r) => r.student_id)).size;
          return [c.name, signed.size, hasAccount, rosterIds.size, attended, finished] as (string | number)[];
        }).filter((r) => (r[1] as number) + (r[3] as number) > 0).sort((a, b) => (b[1] as number) - (a[1] as number));
        setTable(ctx, {
          title: "Sign-ups and headcount by course",
          columns: ["Course", "Signed up", "Has an account", "On the roster", "Attended", "Finished"],
          rows,
          counted:
            "People, one per email per course. Signed up = anyone on the landing-page signups, invites, Eventbrite orders, invite list or roster. Has an account = their email matches a learner account. On the roster = enrolled in the course. Attended = at least one check-in. Finished = a certificate on record.",
          filters: [LEARNER_NOTE, `Courses: ${matched.length === ctx.courses.length ? "all in this program" : matched.map((c) => c.name).join(", ")}. Courses with nobody signed up are left out.`],
          window: null,
          extra: ["Same sources as the course Signups screen. Courses that never logged attendance show 0 attended, which means not tracked."],
        });
        return { courses: rows.length, rows: rows.slice(0, 12) };
      },
    }),

    learner_demographics: tool({
      description:
        "Where learners live and how old they are, for funder and grant reports. Counts people grouped by any of course, state, city, age_band. City and state come from the ZIP on the learner's profile (or their latest survey answer); age comes from date of birth. Optionally only people who attended at least one session, or an age range. No names or emails.",
      inputSchema: jsonSchema<{ course?: string; group_by?: string[]; attended_only?: boolean; age_min?: number; age_max?: number }>({
        type: "object", additionalProperties: false,
        properties: {
          course: courseProp,
          group_by: { type: "array", items: { type: "string", enum: ["course", "state", "city", "age_band"] }, description: "Default course, state, city." },
          attended_only: { type: "boolean", description: "Only people with at least one attendance check-in for that course." },
          age_min: { type: "number", description: "Keep only people at least this old." },
          age_max: { type: "number", description: "Keep only people this age or younger." },
        },
      }),
      execute: async ({ course, group_by, attended_only, age_min, age_max }) => {
        ctx.toolsUsed.push("learner_demographics");
        const { matched, error } = badCourse(ctx, course);
        if (error) return { error };
        const dims = (group_by?.length ? group_by : ["course", "state", "city"]).filter((d, i, a) => a.indexOf(d) === i);
        const slugs = matched.map((c) => c.slug);
        const enr = await enrollments(ctx, slugs);
        if (enr.error) return { error: "Could not read enrollments." };
        let pairs = enr.rows;
        if (attended_only) {
          const att = await pageAll<{ student_id: string; track: string }>((f, t) => ctx.svc.from("attendance").select("student_id, track").in("track", slugs).range(f, t));
          if (att.error) return { error: "Could not read attendance." };
          const seen = new Set(att.rows.map((a) => `${a.student_id}|${a.track}`));
          pairs = pairs.filter((p) => seen.has(`${p.student_id}|${p.track_slug}`));
        }
        const studs = await studentsByIds(ctx, pairs.map((p) => p.student_id));
        pairs = pairs.filter((p) => isLearner(studs.get(p.student_id)));
        const ids = [...new Set(pairs.map((p) => p.student_id))];

        // Profiles are often blank where the intake or mid-program survey has the answer.
        const need = ids.filter((i) => !zip5(studs.get(i)?.zip) || !studs.get(i)?.date_of_birth);
        const fromSurvey = new Map<string, { zip?: string; dob?: string }>();
        for (const part of chunk(need)) {
          const { data } = await ctx.svc.from("survey_responses").select("student_id, responses, completed_at").in("student_id", part).order("completed_at", { ascending: false });
          for (const r of (data ?? []) as { student_id: string; responses: Record<string, unknown> | null }[]) {
            const cur = fromSurvey.get(r.student_id) ?? {};
            const rs = r.responses ?? {};
            const z = String(rs.zip_code ?? rs.mid_zip_code ?? "");
            const d = String(rs.date_of_birth ?? "");
            if (!cur.zip && zip5(z)) cur.zip = z;
            if (!cur.dob && d) cur.dob = d;
            fromSurvey.set(r.student_id, cur);
          }
        }
        const zipOf = (s: StudentRow) => (zip5(s.zip) ? s.zip : fromSurvey.get(s.id)?.zip) ?? null;
        const dobOf = (s: StudentRow) => s.date_of_birth ?? fromSurvey.get(s.id)?.dob ?? null;
        const places = await lookupZips(ids.map((i) => zipOf(studs.get(i)!)));
        const name = new Map(ctx.courses.map((c) => [c.slug, c.name]));

        const counts = new Map<string, { key: string[]; n: number }>();
        let kept = 0;
        for (const p of pairs) {
          const s = studs.get(p.student_id)!;
          const age = ageOf(dobOf(s));
          if ((age_min !== undefined || age_max !== undefined) && age === null) continue;
          if (age_min !== undefined && age! < age_min) continue;
          if (age_max !== undefined && age! > age_max) continue;
          kept++;
          const place = placeFor(places, zipOf(s));
          const state = place.state || s.state || "Unknown";
          const key = dims.map((d) => (d === "course" ? name.get(p.track_slug) ?? p.track_slug : d === "state" ? state : d === "city" ? place.city || "Unknown" : ageBand(dobOf(s))));
          const k = key.join("\u0000");
          const cur = counts.get(k) ?? { key, n: 0 };
          cur.n += 1;
          counts.set(k, cur);
        }
        const label = (d: string) => ({ course: "Course", state: "State", city: "City", age_band: "Age" })[d] ?? d;
        const rows = [...counts.values()].sort((a, b) => b.n - a.n || a.key.join().localeCompare(b.key.join())).map((c) => [...c.key, c.n] as (string | number)[]);
        const filters = [LEARNER_NOTE, `Courses: ${matched.length === ctx.courses.length ? "all in this program" : matched.map((c) => c.name).join(", ")}.`];
        filters.push(attended_only ? "Only people with at least one attendance check-in." : "Everyone enrolled, whether or not they attended.");
        if (age_min !== undefined || age_max !== undefined) filters.push(`Ages ${age_min ?? 0} to ${age_max ?? "any"}; people with no birth date are left out.`);
        setTable(ctx, {
          title: `Learners by ${dims.map(label).join(", ").toLowerCase()}`,
          columns: [...dims.map(label), "Learners"],
          rows,
          counted: `People enrolled, grouped by ${dims.map(label).join(", ").toLowerCase()}. ${kept} enrollments in total; someone in two courses is counted in each when Course is a column.`,
          filters: [...filters, "Place comes from the profile ZIP, else the latest survey ZIP. Unknown means no valid ZIP or birth date on file."],
          window: null,
          extra: ["Counts only, no names or emails."],
        });
        return { total: kept, groups: rows.length, top: rows.slice(0, 5) };
      },
    }),

    learner_progress: tool({
      description:
        "Roster with progress for one course: name, email, enrolled date, first opened, last active, weeks completed, certificate. Use for 'who logged in', 'whose completion changed between dates', last activity, status exports. Dates narrow to people active or progressing in that window.",
      inputSchema: jsonSchema<{ course: string; from?: string; to?: string; only_active?: boolean }>({
        type: "object", additionalProperties: false, required: ["course"],
        properties: {
          course: courseProp, from: fromProp, to: toProp,
          only_active: { type: "boolean", description: "With dates: keep only people who were active or finished a week inside the window." },
        },
      }),
      execute: async ({ course, from, to, only_active }) => {
        ctx.toolsUsed.push("learner_progress");
        const bad = checkWindow(win(from, to));
        if (bad) return { error: bad };
        const { matched, error } = badCourse(ctx, course);
        if (error) return { error };
        if (matched.length > 1) return { error: `More than one course matches: ${matched.map((c) => c.name).join(", ")}. Ask which one.` };
        const c = matched[0];
        const w = win(from, to);
        const [enr, weeks, done] = await Promise.all([
          enrollments(ctx, [c.slug]),
          pageAll<{ user_id: string; completed_at: string | null }>((f, t) => ctx.svc.from("week_progress").select("user_id, completed_at").eq("track_slug", c.slug).range(f, t)),
          pageAll<{ student_id: string; completed_at: string | null }>((f, t) => ctx.svc.from("track_completions").select("student_id, completed_at").eq("track_slug", c.slug).range(f, t)),
        ]);
        if (enr.error || weeks.error || done.error) return { error: "Could not read progress." };
        const studs = await studentsByIds(ctx, enr.rows.map((r) => r.student_id));
        const wk = new Map<string, { all: number; inWin: number }>();
        for (const r of weeks.rows) {
          if (!r.completed_at) continue;
          const cur = wk.get(r.user_id) ?? { all: 0, inWin: 0 };
          cur.all += 1;
          if (inWindow(r.completed_at, w)) cur.inWin += 1;
          wk.set(r.user_id, cur);
        }
        const cert = new Map(done.rows.map((r) => [r.student_id, r.completed_at]));
        const hasWin = !!(from || to);
        let people = enr.rows.map((e) => ({ e, s: studs.get(e.student_id) })).filter((x): x is { e: Enrollment; s: StudentRow } => isLearner(x.s));
        if (only_active && hasWin) {
          people = people.filter(({ s }) => inWindow(s.last_activity_at ?? s.last_seen_at, w) || inWindow(s.welcome_seen_at, w) || (wk.get(s.id)?.inWin ?? 0) > 0);
        }
        const shown = people.slice(0, MAX_ROWS);
        const rows = shown.map(({ e, s }) => [
          fullName(s), s.email ?? "", dateOnly(e.created_at), dateOnly(s.welcome_seen_at) || "Never", dateOnly(s.last_activity_at ?? s.last_seen_at) || "Never",
          wk.get(s.id)?.all ?? 0, ...(hasWin ? [wk.get(s.id)?.inWin ?? 0] : []), dateOnly(cert.get(s.id)) || "",
        ]);
        ctx.logAccess("assistant_learner_progress", rows.length);
        setTable(ctx, {
          title: `${c.name}: roster and progress`,
          columns: ["Name", "Email", "Enrolled on", "First opened", "Last active", "Weeks done", ...(hasWin ? ["Weeks done in window"] : []), "Certificate on"],
          rows,
          counted: `People on the ${c.name} roster, one row each (${people.length} people).`,
          filters: [LEARNER_NOTE, only_active && hasWin ? "Only people who opened the course, were last active, or finished a week inside the window." : "Everyone on the roster."],
          window: hasWin ? w : null,
          extra: [
            "First opened is when the learner first saw the welcome screen. Last active is the latest platform activity, not only this course.",
            ...(rows.length < people.length ? [cappedNote(MAX_ROWS)] : []),
          ],
        });
        return { people: people.length, neverOpened: people.filter((p) => !p.s.welcome_seen_at).length };
      },
    }),

    attendance_report: tool({
      description:
        "Attendance per course: how many enrolled, how many attended at least one session, total check-ins. With detail 'people', lists who attended with sessions attended and homework submitted. Use for 'who actually attended' and attendance plus homework in one view.",
      inputSchema: jsonSchema<{ course?: string; from?: string; to?: string; detail?: "summary" | "people" }>({
        type: "object", additionalProperties: false,
        properties: { course: courseProp, from: fromProp, to: toProp, detail: { type: "string", enum: ["summary", "people"], description: "summary (default) or a list of people." } },
      }),
      execute: async ({ course, from, to, detail }) => {
        ctx.toolsUsed.push("attendance_report");
        const bad = checkWindow(win(from, to));
        if (bad) return { error: bad };
        const { matched, error } = badCourse(ctx, course);
        if (error) return { error };
        const slugs = matched.map((c) => c.slug);
        const w = win(from, to);
        const [enr, att] = await Promise.all([
          enrollments(ctx, slugs),
          pageAll<{ student_id: string; track: string; week_number: number | null; session_number: number | null; checked_in_at: string | null }>((f, t) => {
            let q = ctx.svc.from("attendance").select("student_id, track, week_number, session_number, checked_in_at").in("track", slugs);
            if (from) q = q.gte("checked_in_at", startOf(from));
            if (to) q = q.lt("checked_in_at", startOf(to));
            return q.range(f, t);
          }),
        ]);
        if (enr.error || att.error) return { error: "Could not read attendance." };
        const studs = await studentsByIds(ctx, [...enr.rows, ...att.rows].map((r) => r.student_id));
        const real = (id: string) => isLearner(studs.get(id));
        const name = new Map(ctx.courses.map((c) => [c.slug, c.name]));
        const attReal = att.rows.filter((a) => real(a.student_id));
        const base = [LEARNER_NOTE, `Courses: ${matched.length === ctx.courses.length ? "all in this program" : matched.map((c) => c.name).join(", ")}.`];

        if (detail === "people") {
          const subs = await pageAll<{ student_id: string; track_slug: string; week_number: number | null }>((f, t) => ctx.svc.from("submissions").select("student_id, track_slug, week_number").in("track_slug", slugs).range(f, t));
          const hw = new Map<string, number>();
          for (const s of subs.rows) hw.set(`${s.student_id}|${s.track_slug}`, (hw.get(`${s.student_id}|${s.track_slug}`) ?? 0) + 1);
          const per = new Map<string, { n: number; sessions: Set<string>; last: string }>();
          for (const a of attReal) {
            const k = `${a.student_id}|${a.track}`;
            const cur = per.get(k) ?? { n: 0, sessions: new Set(), last: "" };
            cur.sessions.add(`${a.week_number}-${a.session_number}`);
            cur.n += 1;
            if ((a.checked_in_at ?? "") > cur.last) cur.last = a.checked_in_at ?? "";
            per.set(k, cur);
          }
          const rows = [...per.entries()].slice(0, MAX_ROWS).map(([k, v]) => {
            const [sid, track] = k.split("|");
            const s = studs.get(sid)!;
            return [fullName(s), s.email ?? "", name.get(track) ?? track, v.sessions.size, hw.get(k) ?? 0, dateOnly(v.last)];
          }).sort((a, b) => String(a[2]).localeCompare(String(b[2])) || String(a[0]).localeCompare(String(b[0])));
          ctx.logAccess("assistant_attendance_people", rows.length);
          setTable(ctx, {
            title: "Who attended",
            columns: ["Name", "Email", "Course", "Sessions attended", "Homework submitted", "Last check-in"],
            rows,
            counted: "People with at least one check-in, one row per person per course. Sessions attended counts distinct sessions. Homework submitted counts submissions for that course.",
            filters: base,
            window: w,
          });
          return { people: rows.length };
        }

        const rows = matched.map((c) => {
          const enrolled = new Set(enr.rows.filter((r) => r.track_slug === c.slug && real(r.student_id)).map((r) => r.student_id)).size;
          const mine = attReal.filter((a) => a.track === c.slug);
          const attended = new Set(mine.map((a) => a.student_id)).size;
          const sessions = new Set(mine.map((a) => `${a.week_number}-${a.session_number}`)).size;
          return [c.name, enrolled, attended, mine.length, sessions] as (string | number)[];
        }).filter((r) => (r[1] as number) > 0 || (r[3] as number) > 0);
        setTable(ctx, {
          title: "Attendance by course",
          columns: ["Course", "Enrolled", "Attended at least once", "Check-ins", "Sessions with a check-in"],
          rows,
          counted: "Enrolled = people on the roster. Attended = distinct people with a check-in in the window. Check-ins = every check-in row.",
          filters: base,
          window: w,
          extra: ["A course with 0 attended and people enrolled usually never logged attendance on the platform. That means not tracked, not that nobody came."],
        });
        return { courses: rows.length, rows: rows.slice(0, 12) };
      },
    }),

    certificates_issued: tool({
      description:
        "Certificates issued (course completions on record) per course, or with detail 'people' the list of who got one and when. Use for 'how many certificates', 'who has a certificate', 'did X get theirs'.",
      inputSchema: jsonSchema<{ course?: string; from?: string; to?: string; detail?: "summary" | "people" }>({
        type: "object", additionalProperties: false,
        properties: { course: courseProp, from: fromProp, to: toProp, detail: { type: "string", enum: ["summary", "people"] } },
      }),
      execute: async ({ course, from, to, detail }) => {
        ctx.toolsUsed.push("certificates_issued");
        const bad = checkWindow(win(from, to));
        if (bad) return { error: bad };
        const { matched, error } = badCourse(ctx, course);
        if (error) return { error };
        const w = win(from, to);
        const got = await pageAll<{ student_id: string; track_slug: string; completed_at: string | null; certificate_id: string | null }>((f, t) => {
          let q = ctx.svc.from("track_completions").select("student_id, track_slug, completed_at, certificate_id").in("track_slug", matched.map((c) => c.slug));
          if (from) q = q.gte("completed_at", startOf(from));
          if (to) q = q.lt("completed_at", startOf(to));
          return q.range(f, t);
        });
        if (got.error) return { error: "Could not read certificates." };
        const studs = await studentsByIds(ctx, got.rows.map((r) => r.student_id));
        const rowsIn = got.rows.filter((r) => isLearner(studs.get(r.student_id)));
        const name = new Map(ctx.courses.map((c) => [c.slug, c.name]));
        const filters = [LEARNER_NOTE, `Courses: ${matched.length === ctx.courses.length ? "all in this program" : matched.map((c) => c.name).join(", ")}.`];
        if (detail === "people") {
          const rows = rowsIn.slice(0, MAX_ROWS).map((r) => {
            const s = studs.get(r.student_id)!;
            return [fullName(s), s.email ?? "", name.get(r.track_slug) ?? r.track_slug, dateOnly(r.completed_at), r.certificate_id ? "Yes" : "No file"];
          });
          ctx.logAccess("assistant_certificates_people", rows.length);
          setTable(ctx, {
            title: "Certificates issued",
            columns: ["Name", "Email", "Course", "Issued on", "Certificate file"],
            rows, counted: "One row per completion on record (a person finishing two courses has two rows).", filters, window: w,
          });
          return { total: rows.length };
        }
        const per = new Map<string, number>();
        for (const r of rowsIn) per.set(r.track_slug, (per.get(r.track_slug) ?? 0) + 1);
        const rows = [...per.entries()].map(([s, n]) => [name.get(s) ?? s, n] as [string, number]).sort((a, b) => b[1] - a[1]);
        setTable(ctx, {
          title: "Certificates issued by course",
          columns: ["Course", "Certificates"],
          rows, counted: "Completions on record per course. Finishing a course is when the certificate is issued.", filters, window: w,
        });
        return { total: rowsIn.length, top: rows.slice(0, 5) };
      },
    }),
  };
}
