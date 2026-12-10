// Turns a name the model heard ("the Security+ course") into a real row.
// Deterministic on purpose: a model-guessed slug is a wrong-course write. Zero or
// several matches comes back as a question for the person, never a pick.

import type { Svc } from "./types";

export type CourseRef = {
  programId: string;
  programSlug: string;
  programName: string;
  trackSlug: string;
  name: string;
  weekSummaries: WeekSummary[] | null;
};

export type WeekSummary = {
  week: number;
  topic: string;
  icon: string;
  date?: string;
  label?: string;
  time?: string;
  durationMinutes?: number;
};

export type Matched<T> = { ok: true; value: T } | { ok: false; ask: string };

// "+" is kept: "Network+" and "Network" are different courses.
export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+]+/g, " ").trim();

type Candidate = { key: string[]; label: string };

/** Exact (normalized) hit wins; otherwise a unique containment hit; else ask. */
export function pickOne<T>(
  query: string,
  items: (T & Candidate)[],
  noun: string,
): Matched<T> {
  const q = norm(query);
  if (!q) return { ok: false, ask: `Which ${noun}?` };
  const exact = items.filter((i) => i.key.some((k) => norm(k) === q));
  if (exact.length === 1) return { ok: true, value: exact[0] };
  const pool =
    exact.length > 1
      ? exact
      : items.filter((i) => i.key.some((k) => norm(k).includes(q) || (norm(k).length >= 4 && q.includes(norm(k)))));
  if (pool.length === 1) return { ok: true, value: pool[0] };
  if (pool.length === 0) return { ok: false, ask: `I couldn't find a ${noun} matching "${query}". Which one do you mean?` };
  const list = pool.slice(0, 6).map((i) => `• ${i.label}`).join("\n");
  return {
    ok: false,
    ask: `More than one ${noun} matches "${query}":\n${list}\nWhich one? Send the whole request again with the exact name.`,
  };
}

export async function findCourse(svc: Svc, query: string): Promise<Matched<CourseRef>> {
  const { data, error } = await svc
    .from("track_overrides")
    .select("program_id, track_slug, name, short_name, week_summaries, programs(slug, name)");
  if (error) return { ok: false, ask: "I couldn't read the course list just now. Try again in a minute." };
  type Row = {
    program_id: string;
    track_slug: string;
    name: string | null;
    short_name: string | null;
    week_summaries: WeekSummary[] | null;
    programs: { slug: string; name: string } | { slug: string; name: string }[] | null;
  };
  const items = ((data ?? []) as unknown as Row[]).map((r) => {
    const prog = Array.isArray(r.programs) ? r.programs[0] : r.programs;
    const name = r.name ?? r.short_name ?? r.track_slug;
    const ref: CourseRef = {
      programId: r.program_id,
      programSlug: prog?.slug ?? "",
      programName: prog?.name ?? "",
      trackSlug: r.track_slug,
      name,
      weekSummaries: Array.isArray(r.week_summaries) ? r.week_summaries : null,
    };
    return {
      ...ref,
      key: [r.track_slug, name, r.short_name ?? ""].filter(Boolean),
      label: `${name} (${prog?.name ?? "no program"})`,
    };
  });
  const m = pickOne(query, items, "course");
  if (!m.ok) return m;
  const { key: _k, label: _l, ...ref } = m.value;
  void _k;
  void _l;
  return { ok: true, value: ref };
}

export type LandingRef = { slug: string; headline: string };

export async function findLandingPage(svc: Svc, query: string): Promise<Matched<LandingRef>> {
  const { data, error } = await svc
    .from("landing_pages")
    .select("slug, headline, archived_at")
    .is("archived_at", null);
  if (error) return { ok: false, ask: "I couldn't read the landing pages just now. Try again in a minute." };
  const items = ((data ?? []) as { slug: string; headline: string }[]).map((r) => ({
    slug: r.slug,
    headline: r.headline,
    key: [r.slug, r.headline],
    label: `${r.headline} (/${r.slug})`,
  }));
  const m = pickOne(query, items, "landing page");
  if (!m.ok) return m;
  return { ok: true, value: { slug: m.value.slug, headline: m.value.headline } };
}
