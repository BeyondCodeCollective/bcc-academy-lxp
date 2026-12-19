import "server-only";
import { tool, jsonSchema } from "ai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { lookupZips, placeFor } from "@/lib/zip-to-city";
import { matchHowTos, type HowTo } from "./howtos";

// Ask LXP is read-only by construction: these are the only things it can do.
// Every query is pinned to the caller's program scope (`trackSlugs` and
// `programIds`, resolved server-side from the host, never from the model), and
// the numbers in a table come from here, never from the model's own text.

export type AnswerTable = { title: string; columns: string[]; rows: (string | number)[][] };
export type AnswerLink = { href: string; label: string };

export type AssistantContext = {
  svc: SupabaseClient;
  programIds: string[];
  /** Courses in scope: slug and display name. */
  courses: { slug: string; name: string }[];
  table: AnswerTable | null;
  link: AnswerLink | null;
  toolsUsed: string[];
};

const MAX_ROWS = 5000;

/** Course by slug or by name, so "Code Along" and "code-along" both land. */
export function resolveCourses(courses: { slug: string; name: string }[], q: string | undefined) {
  if (!q) return courses;
  const n = q.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return courses.filter((c) => {
    const slug = c.slug.toLowerCase().replace(/[^a-z0-9]+/g, " ");
    const name = c.name.toLowerCase().replace(/[^a-z0-9]+/g, " ");
    return slug.includes(n) || name.includes(n) || n.includes(name);
  });
}

type Student = { id: string; zip: string | null; is_test: boolean | null; is_staff: boolean | null };

export function buildAssistantTools(ctx: AssistantContext) {
  return {
    completions_by_city: tool({
      description:
        "Count learners who finished (were issued a certificate for) a course, grouped by city. City comes from each learner's ZIP code. Use for questions like 'how many finished X this month, by city'.",
      inputSchema: jsonSchema<{ course?: string; from?: string; to?: string }>({
        type: "object",
        additionalProperties: false,
        properties: {
          course: { type: "string", description: "Course name or slug, e.g. 'Code Along'. Omit for every course." },
          from: { type: "string", description: "Start date, YYYY-MM-DD, inclusive." },
          to: { type: "string", description: "End date, YYYY-MM-DD, exclusive." },
        },
      }),
      execute: async ({ course, from, to }) => {
        ctx.toolsUsed.push("completions_by_city");
        const matched = resolveCourses(ctx.courses, course);
        if (matched.length === 0) return { error: `No course matches "${course}" in this program.` };
        let q = ctx.svc
          .from("track_completions")
          .select("student_id")
          .in("track_slug", matched.map((c) => c.slug))
          .limit(MAX_ROWS);
        if (from) q = q.gte("completed_at", `${from}T00:00:00Z`);
        if (to) q = q.lt("completed_at", `${to}T00:00:00Z`);
        const { data, error } = await q;
        if (error) return { error: "Could not read completions." };
        const ids = Array.from(new Set((data ?? []).map((r) => (r as { student_id: string }).student_id)));
        if (ids.length === 0) return { total: 0, note: "Nobody finished in that range." };
        const { data: studs } = await ctx.svc.from("students").select("id, zip, is_test, is_staff").in("id", ids);
        const people = ((studs ?? []) as Student[]).filter((s) => !s.is_test && !s.is_staff);
        const places = await lookupZips(people.map((p) => p.zip));
        const byCity = new Map<string, number>();
        for (const p of people) {
          const { city, state } = placeFor(places, p.zip);
          const key = city ? `${city}, ${state}` : "Unknown ZIP";
          byCity.set(key, (byCity.get(key) ?? 0) + 1);
        }
        const rows = [...byCity.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
        ctx.table = {
          title: `${matched.length === 1 ? matched[0].name : "Courses"}: finished by city`,
          columns: ["City", "Finished"],
          rows,
        };
        return { total: people.length, cities: rows.length, top: rows.slice(0, 3) };
      },
    }),

    enrollment_by_course: tool({
      description: "Count enrolled learners per course in this program. Use for 'how many learners are in each course'.",
      inputSchema: jsonSchema<Record<string, never>>({ type: "object", additionalProperties: false, properties: {} }),
      execute: async () => {
        ctx.toolsUsed.push("enrollment_by_course");
        const { data, error } = await ctx.svc
          .from("student_tracks")
          .select("track_slug")
          .in("track_slug", ctx.courses.map((c) => c.slug))
          .limit(MAX_ROWS * 4);
        if (error) return { error: "Could not read enrollments." };
        const counts = new Map<string, number>();
        for (const r of (data ?? []) as { track_slug: string }[]) counts.set(r.track_slug, (counts.get(r.track_slug) ?? 0) + 1);
        const name = new Map(ctx.courses.map((c) => [c.slug, c.name]));
        const rows = [...counts.entries()]
          .map(([slug, n]) => [name.get(slug) ?? slug, n] as [string, number])
          .sort((a, b) => b[1] - a[1]);
        ctx.table = { title: "Enrolled learners by course", columns: ["Course", "Enrolled"], rows };
        return { courses: rows.length, top: rows.slice(0, 3) };
      },
    }),

    find_howto: tool({
      description: "Look up the written steps and the admin screen for a how-to question. Always use this for 'how do I ...' questions; never invent steps or links.",
      inputSchema: jsonSchema<{ topic: string }>({
        type: "object",
        additionalProperties: false,
        required: ["topic"],
        properties: { topic: { type: "string", description: "What the person wants to do, in their words." } },
      }),
      execute: async ({ topic }) => {
        ctx.toolsUsed.push("find_howto");
        const hits: HowTo[] = matchHowTos(topic);
        if (hits.length === 0) return { found: false };
        ctx.link = { href: hits[0].href, label: hits[0].linkLabel };
        return { found: true, title: hits[0].title, steps: hits[0].steps };
      },
    }),
  };
}
