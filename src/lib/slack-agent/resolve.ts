// Turns a name the model heard ("the Security+ course") into a real row.
// Deterministic on purpose: a model-guessed slug is a wrong-course write. Zero or
// several matches comes back as a question for the person, never a pick.

import { isOrg } from "@/lib/programs/org";
import { EVENT_COLUMNS, type EventRow } from "@/lib/events";
import { searchTokens } from "@/lib/people-search";
import { emailPattern, sameEmail } from "@/lib/email-match";
import type { Svc } from "./types";

/** "BCC · Catalyst": the brand tag plus the program, so a card always says which brand it touches. */
export function brandLabel(p: { name: string; org: string | null } | null | undefined): string {
  if (!p) return "no program";
  return `${isOrg(p.org) ? p.org.toUpperCase() : "no brand"} · ${p.name}`;
}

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

export type ProgramRef = { id: string; slug: string; name: string; org: string | null; label: string };

async function allPrograms(svc: Svc): Promise<ProgramRef[] | null> {
  const { data, error } = await svc.from("programs").select("id, slug, name, org");
  if (error) return null;
  return ((data ?? []) as Omit<ProgramRef, "label">[]).map((p) => ({ ...p, label: brandLabel(p) }));
}

export async function programLabelById(svc: Svc, programId: string): Promise<string> {
  return (await allPrograms(svc))?.find((p) => p.id === programId)?.label ?? "no program";
}

export async function findProgram(svc: Svc, query: string): Promise<Matched<ProgramRef>> {
  const all = await allPrograms(svc);
  if (!all) return { ok: false, ask: "I couldn't read the program list just now. Try again in a minute." };
  const m = pickOne(query, all.map((p) => ({ ...p, key: [p.slug, p.name] })), "program");
  if (!m.ok) return m;
  const { key: _k, ...ref } = m.value;
  void _k;
  return { ok: true, value: ref };
}

export type LearnerRef = { id: string; name: string; email: string; programId: string | null };

/** One learner by email (exact) or name. Several matches come back as a question. */
export async function findLearner(svc: Svc, query: string): Promise<Matched<LearnerRef>> {
  const q = query.trim();
  if (!q) return { ok: false, ask: "Which learner? An email is best." };
  const cols = "id, first_name, last_name, email, program_id";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let b: any = svc.from("students").select(cols).eq("is_test", false);
  if (q.includes("@")) {
    b = b.ilike("email", emailPattern(q.toLowerCase()));
  } else {
    const tokens = searchTokens(q);
    if (!tokens.length) return { ok: false, ask: "Which learner? An email is best." };
    for (const t of tokens) b = b.or(`first_name.ilike.%${t}%,last_name.ilike.%${t}%,email.ilike.%${t}%`);
  }
  // No limit on an email: the pattern can match others, and the exact row must not be cut off.
  const { data, error } = await (q.includes("@") ? b : b.limit(7));
  if (error) return { ok: false, ask: "I couldn't read the learner list just now. Try again in a minute." };
  type Row = { id: string; first_name: string | null; last_name: string | null; email: string; program_id: string | null };
  const rows = q.includes("@") ? sameEmail(data as Row[] | null, q) : ((data ?? []) as Row[]);
  const named = (r: Row) => ({ id: r.id, name: [r.first_name, r.last_name].filter(Boolean).join(" ") || r.email, email: r.email, programId: r.program_id });
  if (rows.length === 0) return { ok: false, ask: `I couldn't find a learner matching "${q}". Send their email if you have it.` };
  if (rows.length > 1) {
    const list = rows.slice(0, 6).map((r) => `• ${named(r).name} (${r.email})`).join("\n");
    return { ok: false, ask: `More than one person matches "${q}":\n${list}\nWhich one? Send the whole request again with their email.` };
  }
  return { ok: true, value: named(rows[0]) };
}

export type EventRef = Pick<EventRow, "id" | "slug" | "title" | "status" | "program_id"> & { label: string };

export async function findEvent(svc: Svc, query: string): Promise<Matched<EventRef>> {
  const { data, error } = await svc.from("events").select(EVENT_COLUMNS).is("archived_at", null);
  if (error) return { ok: false, ask: "I couldn't read the event list just now. Try again in a minute." };
  const programs = await allPrograms(svc);
  const items = ((data ?? []) as unknown as EventRow[]).map((e) => {
    const label = programs?.find((p) => p.id === e.program_id)?.label ?? "no program";
    return { id: e.id, slug: e.slug, title: e.title, status: e.status, program_id: e.program_id, key: [e.slug, e.title], label: `${e.title} (${label})`, scope: label };
  });
  const m = pickOne(query, items, "event");
  if (!m.ok) return m;
  const { key: _k, label: _l, scope, ...ref } = m.value;
  void _k;
  void _l;
  return { ok: true, value: { ...ref, label: scope } };
}

export type CohortRef = { id: string; name: string };

/** A cohort inside one course, by its display name. */
export async function findCohort(svc: Svc, programId: string, trackSlug: string, query: string): Promise<Matched<CohortRef>> {
  const { data, error } = await svc.from("cohorts").select("id, name, display_name").eq("track_slug", trackSlug).eq("program_id", programId);
  if (error) return { ok: false, ask: "I couldn't read the cohort list just now. Try again in a minute." };
  const items = ((data ?? []) as { id: string; name: string; display_name: string | null }[]).map((c) => ({
    id: c.id,
    name: c.display_name ?? c.name,
    key: [c.display_name ?? "", c.name],
    label: c.display_name ?? c.name,
  }));
  const m = pickOne(query, items, "cohort");
  if (!m.ok) return m;
  return { ok: true, value: { id: m.value.id, name: m.value.name } };
}
