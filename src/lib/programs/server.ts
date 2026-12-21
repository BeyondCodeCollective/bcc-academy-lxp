import { cache } from "react";
import { headers, cookies } from "next/headers";
import { getProgramBySlug, getProgramByDomain, isKnownProgramHost, hasTsConfigSlug, getHomeProgramForTrack, getTrackBySlug } from "./index";
import type { ProgramConfig, TrackConfig, OfficeHour } from "./types";
import { createServiceClient } from "@/lib/supabase/server";
import { PREVIEW_COOKIE, LUNCH_LEARN_PREVIEW_SLUG } from "@/lib/auth/preview-mode";
import { getHiddenTrackSlugs } from "@/lib/programs/hidden";
import { mayUseProgramOverride } from "@/lib/programs/override-entitlement";
import { isOrg, type Org } from "@/lib/programs/org";

/**
 * Get the current program config in a server component or server action.
 *
 * Resolution order (first match wins):
 *  1. `program-override` cookie, honored only for a program the signed-in
 *     user is entitled to (override-entitlement.ts).
 *  2. `x-program-slug` request header — set by middleware on every request
 *     so server actions (which don't receive the original URL) can read it.
 *  3. `program-slug` cookie — fallback for requests where the header hasn't
 *     propagated yet (e.g. first render on a cold edge node).
 *  4. Domain-based lookup — bccacademy.io → marketing; everything else
 *     (Vercel preview URLs, localhost) → catalyst.
 *
 * Track-level metadata from `track_overrides` is layered on top of the
 * static TS config (null in DB = use config default), so admins can edit
 * track name, instructor, description, dates, weekSummaries, etc. without
 * a code deploy.
 *
 * For client components inside /dashboard: use `useProgram()` from
 * @/lib/programs/context — the layout already provides it via ProgramProvider.
 * For client components outside /dashboard (e.g. public survey pages):
 * use `useProgramSlug()` from @/lib/programs/use-program-slug.
 */
export async function getProgram(): Promise<ProgramConfig> {
  const base = await resolveBaseProgram();
  // Hidden courses disappear from EVERY consumer of the current-program
  // config — learner pages, admin dropdowns, pickers. Surfaces that must see
  // hidden courses (Manage Courses' restore list) use getProgramWithOverrides,
  // which stays unfiltered. Independent of the overrides, so fetched alongside.
  const [program, hidden] = await Promise.all([
    applyTrackOverrides(base),
    getHiddenTrackSlugs(),
  ]);
  if (hidden.size === 0) return program;
  return { ...program, tracks: program.tracks.filter((t) => !hidden.has(t.slug)) };
}

/**
 * Resolve a track and the program it should render under. Tries the current
 * (domain/cookie-resolved) program first; if the slug isn't there — which
 * happens whenever a course lives in a different program than the one the host
 * pins you to (e.g. the bccacademy.io apex, or a BGC course while you're in
 * Upskill Bahamas) — it falls back to the track's home program so the course
 * opens instead of bouncing to /dashboard. Returns null only when no program
 * anywhere owns the slug.
 */
export async function resolveTrackProgram(
  slug: string,
): Promise<{ program: ProgramConfig; track: TrackConfig } | null> {
  const current = await getProgram();
  const inCurrent = getTrackBySlug(current, slug);
  if (inCurrent) return { program: current, track: inCurrent };

  const home = getHomeProgramForTrack(slug);
  if (home && home.slug !== current.slug) {
    const withOverrides = await getProgramWithOverrides(home.slug);
    const track = getTrackBySlug(withOverrides, slug);
    if (track) return { program: withOverrides, track };
  }

  // A course built in the admin has no TS home: its program is whichever one
  // owns its track_overrides row. Without this, opening it while standing in
  // any other program resolved to null and bounced the viewer to /dashboard.
  if (!home) {
    const { data } = await createServiceClient()
      .from("track_overrides")
      .select("programs!inner(slug)")
      .eq("track_slug", slug)
      .limit(1)
      .maybeSingle<{ programs: { slug: string } }>();
    const ownerSlug = data?.programs.slug;
    if (ownerSlug && ownerSlug !== current.slug) {
      const owner = hasTsConfigSlug(ownerSlug)
        ? await getProgramWithOverrides(ownerSlug)
        : await fetchDynamicProgram(ownerSlug);
      const track = owner ? getTrackBySlug(owner, slug) : undefined;
      if (owner && track) return { program: owner, track };
    }
  }
  return null;
}

/** The legacy synchronous resolution — TS config only, no DB. */
export async function resolveBaseProgram(): Promise<ProgramConfig> {
  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";

  if (isKnownProgramHost(host)) {
    return getProgramByDomain(host);
  }

  const c = await cookies();

  const resolveSlug = async (slug: string): Promise<ProgramConfig | null> => {
    if (hasTsConfigSlug(slug)) return getProgramBySlug(slug);
    return fetchDynamicProgram(slug);
  };

  // Preview overlay (super-admin "preview as student"): render the previewed
  // course's program skin. Transient — driven by the preview cookie itself
  // (8h, self-clearing), NOT a sticky program-override — so the context
  // reverts the moment preview ends instead of stranding the admin in the
  // previewed program. Only super-admins can set this cookie, so its presence
  // is sufficient authorization. Highest priority while active.
  // Multi-course preview stores comma-separated slugs; the FIRST course
  // decides the program skin (all previewed courses live in one program).
  const previewSlug = (c.get(PREVIEW_COOKIE)?.value ?? "").split(",")[0].trim();
  if (previewSlug && previewSlug !== LUNCH_LEARN_PREVIEW_SLUG) {
    const home = getHomeProgramForTrack(previewSlug);
    if (home) return home;
    // Builder-created courses have no TS config; their home program lives on
    // their track_overrides row and can be ANY program. (The old blanket
    // Catalyst fallback rendered a Beyond Code Centers course preview in the
    // Catalyst shell, where the slug then failed the program filter and the
    // preview silently degraded to the admin's own view.)
    const overrideProgramSlug = await resolveHomeProgramSlug(previewSlug);
    if (overrideProgramSlug) {
      const resolved = await resolveSlug(overrideProgramSlug);
      if (resolved) return resolved;
    }
    // Unknown slug (stale cookie, deleted course): Catalyst keeps the shell
    // usable; getProgram() layers builder tracks on via overrides.
    return getProgramBySlug("catalyst");
  }

  // Client-writable, so only honored for a program the user belongs to
  // (see override-entitlement.ts). Anything else falls through to the
  // host-derived header, same as having no override at all.
  const overrideSlug = c.get("program-override")?.value;
  if (overrideSlug && (await mayUseProgramOverride(overrideSlug))) {
    const resolved = await resolveSlug(overrideSlug);
    if (resolved) return resolved;
  }

  const headerSlug = h.get("x-program-slug");
  if (headerSlug) {
    const resolved = await resolveSlug(headerSlug);
    if (resolved) return resolved;
  }

  const cookieSlug = c.get("program-slug")?.value;
  if (cookieSlug) {
    const resolved = await resolveSlug(cookieSlug);
    if (resolved) return resolved;
    // Stale cookie for an unknown slug — fall through to next resolution step.
    // Old behavior was to silently return catalyst; now we try the header and
    // cookie-slug before domain-fallback, which is more correct.
  }

  return getProgramByDomain(host);
}

/** Row shape returned by Supabase for the track_overrides table. */
type TrackOverrideRow = {
  track_slug: string;
  name: string | null;
  short_name: string | null;
  description: string | null;
  instructor: string | null;
  start_date: string | null;
  kickoff_time_utc: string | null;
  companion_of: string | null;
  cover_image_url: string | null;
  total_weeks: number | null;
  unit_label: string | null;
  sessions_per_week: number | null;
  last_session_day_offset: number | null;
  session_times: string[] | null;
  week_summaries: { week: number; topic: string; icon: string; date?: string; label?: string }[] | null;
  default_reflection_prompts: string[] | null;
  submissions_enabled: boolean | null;
  reflections_enabled: boolean | null;
  exit_survey_enabled: boolean | null;
  staff_cohort: boolean | null;
  sequential_gating: boolean | null;
  phase: string | null;
  office_hours: OfficeHour[] | null;
  self_paced: boolean | null;
};

// ─── Dynamic Program Resolution ──────────────────────────────────────────────

type DynamicProgramRow = {
  id: string;
  slug: string;
  name: string | null;
  accent?: string | null;
  logo_url?: string | null;
};

/**
 * Postgres hands back a timestamptz as `2026-07-13 22:30:00+00` (space, not
 * `T`). That instant is correct but the literal string ends up in a calendar
 * URL, so normalize to a strict ISO instant. An unparseable value becomes
 * `undefined` — surfaces that need an exact time must hide, never guess.
 */
function toIsoInstant(value: string | null): string | undefined {
  if (!value) return undefined;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

function buildTrackFromOverride(row: TrackOverrideRow): TrackConfig {
  const totalWeeks = row.total_weeks ?? 12;
  const sessionsPerWeek = row.sessions_per_week ?? 2;
  const unitLabel = row.unit_label?.trim() || "Week";
  // When a track is modeled as individual sessions (unit_label "Session", e.g.
  // Security+/Network+), each unit IS one session — so it has exactly one.
  // `sessions_per_week` there is the weekly meeting cadence, not sessions per
  // unit. Week-modeled tracks keep the per-week session count.
  const sessionsPerUnit = unitLabel === "Session" ? 1 : sessionsPerWeek;
  const weekSummaries =
    (row.week_summaries as
      | { week: number; topic: string; icon: string; date?: string; label?: string }[]
      | null) ?? [];

  // Generate a WeekConfig for each week so the admin curriculum editor
  // renders week tabs just like it does for TS-config courses.
  const weeks = Array.from({ length: totalWeeks }, (_, i) => {
    const weekNum = i + 1;
    const summary = weekSummaries.find((s) => s.week === weekNum);
    return {
      week: weekNum,
      title: summary?.topic ?? `Week ${weekNum}`,
      icon: summary?.icon ?? "📅",
      subtitle: "",
      description: "",
      objectives: [] as string[],
      sessions: Array.from({ length: sessionsPerUnit }, (_, j) => ({
        title: `Session ${j + 1}`,
        time: "",
      })),
    };
  });

  return {
    slug: row.track_slug,
    name: row.name ?? row.track_slug,
    shortName: row.short_name ?? row.name ?? row.track_slug,
    description: row.description ?? undefined,
    phase: (row.phase as TrackConfig["phase"] | null) ?? "core",
    type: "weekly",
    totalWeeks,
    unitLabel,
    sessionsPerWeek,
    // No start_date = not scheduled: mark TBD (holding page, "Dates TBD"
    // labels) with a far-future date so nothing unlocks by accident.
    startDate: row.start_date ?? "2099-01-01",
    kickoffTimeUtc: toIsoInstant(row.kickoff_time_utc),
    companionOf: row.companion_of ?? undefined,
    coverImageUrl: row.cover_image_url ?? undefined,
    startDateTbd: !row.start_date,
    instructor: row.instructor ?? "",
    sessionTimes: (row.session_times as string[] | null) ?? [],
    lastSessionDayOffset: row.last_session_day_offset ?? 0,
    weekSummaries,
    weeks,
    defaultReflectionPrompts: (row.default_reflection_prompts as string[] | null) ?? [],
    submissionsEnabled: row.submissions_enabled ?? true,
    reflectionsEnabled: row.reflections_enabled ?? true,
    exitSurveyEnabled: row.exit_survey_enabled ?? false,
    staffCohort: row.staff_cohort ?? false,
    sequentialGating: row.sequential_gating ?? undefined,
    officeHours: (row.office_hours as OfficeHour[] | null) ?? undefined,
    // Builder courses default to cohort semantics; a self-paced course (e.g.
    // an instructor-mode track) opts in via track_overrides.self_paced.
    selfPaced: row.self_paced ?? undefined,
  };
}

function buildProgramFromDB(
  programRow: DynamicProgramRow,
  trackRows: TrackOverrideRow[],
): ProgramConfig {
  const displayName = programRow.name ?? programRow.slug;
  // Org branding lives on the programs row (phase 1 of the DB-driven
  // migration). Null accent/logo = platform default (cobalt / BCC wordmark).
  const accent = programRow.accent && /^#[0-9a-fA-F]{6}$/.test(programRow.accent)
    ? programRow.accent
    : "#1D59FF";
  return {
    slug: programRow.slug,
    name: displayName,
    tagline: "",
    domain: "bccacademy.io",
    dnsReady: false,
    logo: programRow.logo_url ?? "/catalyst/logo.svg",
    logoLight: programRow.logo_url ?? "/images/bcc/logos/bcc-horizontal-ink.svg",
    colors: {
      primary: accent,
      primaryHover: accent,
      accent,
      tagline: "#888888",
    },
    defaultCohort: {
      name: "cohort-1",
      displayName: "Cohort 1",
      startDate: "2099-01-01",
      totalWeeks: trackRows[0] ? (trackRows[0].total_weeks ?? 12) : 12,
    },
    tracks: trackRows.map(buildTrackFromOverride),
    requireInviteLink: false,
    coppa: { required: false },
    seo: {
      title: displayName,
      description: "",
      ogTitle: displayName,
      ogDescription: "",
    },
    organization: "Beyond Code Collective",
  };
}

/**
 * Fetch a dynamic (DB-created) program by slug. Returns null when no
 * is_dynamic program with that slug exists. TTL-cached like track_overrides.
 */
/**
 * Admin-created organizations (programs.is_dynamic), name-sorted. These have
 * no TS config, so every surface that enumerates "all programs" from the
 * config registry must append this list or dynamic orgs silently vanish
 * (switcher, Manage Courses, program access, search).
 */
/**
 * Every admin-created organization row, one query per request. The switcher
 * lists them and then resolves each one; before this each org cost its own
 * programs lookup plus its own track_overrides query (2N round trips).
 */
const fetchDynamicProgramRows = cache(async (): Promise<DynamicProgramRow[]> => {
  try {
    const { data } = await createServiceClient()
      .from("programs")
      .select("id, slug, name, accent, logo_url")
      .eq("is_dynamic", true)
      .order("name", { ascending: true });
    return (data ?? []) as DynamicProgramRow[];
  } catch (err) {
    console.warn("[fetchDynamicProgramRows] failed:", err);
    return [];
  }
});

export async function listDynamicPrograms(): Promise<{ slug: string; name: string }[]> {
  const rows = await fetchDynamicProgramRows();
  return rows.map((r) => ({ slug: r.slug, name: r.name ?? r.slug }));
}

/**
 * Programs owned by one organization (programs.org), name-sorted. Covers both
 * built-in and admin-created programs. The learn.* entrances list from this.
 * Returns [] when the read fails so an entrance degrades to empty, not a 500.
 */
export async function listProgramsForOrg(org: Org): Promise<{ slug: string; name: string }[]> {
  if (!isOrg(org)) return [];
  try {
    const { data } = await createServiceClient()
      .from("programs")
      .select("slug, name")
      .eq("org", org)
      .order("name", { ascending: true });
    return ((data ?? []) as { slug: string; name: string | null }[]).map((r) => ({
      slug: r.slug,
      name: r.name ?? r.slug,
    }));
  } catch (err) {
    console.warn("[listProgramsForOrg] failed:", err);
    return [];
  }
}

export async function fetchDynamicProgram(slug: string): Promise<ProgramConfig | null> {
  const [rows, overrides] = await Promise.all([fetchDynamicProgramRows(), fetchAllOverrides()]);
  const programRow = rows.find((r) => r.slug === slug);
  if (!programRow) return null;
  return buildProgramFromDB(programRow, [...(overrides.get(slug)?.values() ?? [])]);
}

/**
 * Merge `track_overrides` from DB onto the static program config. Field-by-
 * field null-fallback: any non-null DB value wins; null = use TS default.
 * Same semantics as `resolveSessionContent` (src/lib/session-content.ts:42).
 *
 * Cached per-request via React.cache (layout + page share one roundtrip).
 */
const OVERRIDE_COLUMNS =
  "track_slug, name, short_name, description, instructor, start_date, kickoff_time_utc, companion_of, cover_image_url, total_weeks, unit_label, sessions_per_week, last_session_day_offset, session_times, week_summaries, default_reflection_prompts, submissions_enabled, reflections_enabled, exit_survey_enabled, staff_cohort, sequential_gating, phase, office_hours, self_paced";

/**
 * Every track_overrides row, grouped by owning program slug, in ONE round trip
 * per request (React.cache). The table is small (tens of rows), and before
 * this each program config resolved slug → id and then its rows separately,
 * so a plain admin page issued ~17 queries against programs/track_overrides.
 */
const fetchAllOverrides = cache(
  async (): Promise<Map<string, Map<string, TrackOverrideRow>>> => {
    const bySlug = new Map<string, Map<string, TrackOverrideRow>>();
    try {
      const { data } = await createServiceClient()
        .from("track_overrides")
        .select(`${OVERRIDE_COLUMNS}, programs!inner(slug)`);
      for (const raw of data ?? []) {
        const { programs, ...row } = raw as unknown as TrackOverrideRow & { programs: { slug: string } | null };
        const slug = programs?.slug;
        if (!slug) continue;
        let map = bySlug.get(slug);
        if (!map) bySlug.set(slug, (map = new Map()));
        map.set(row.track_slug, row as TrackOverrideRow);
      }
    } catch (err) {
      console.warn("[getProgram] track_overrides fetch failed:", err);
    }
    return bySlug;
  },
);

/** Returns a TS-config program with DB track overrides applied (includes builder-created tracks). */
export async function getProgramWithOverrides(slug: string): Promise<ProgramConfig> {
  const base = getProgramBySlug(slug);
  return applyTrackOverrides(base);
}

/**
 * Home program slug for a track — TS config first, then the DB for
 * builder-created courses (their only record is a track_overrides row under
 * the owning program, invisible to getHomeProgramForTrack). Null when no
 * program anywhere owns the slug.
 */
export async function resolveHomeProgramSlug(trackSlug: string): Promise<string | null> {
  const home = getHomeProgramForTrack(trackSlug);
  if (home) return home.slug;
  try {
    const svc = createServiceClient();
    const { data } = await svc
      .from("track_overrides")
      .select("programs(slug)")
      .eq("track_slug", trackSlug)
      .maybeSingle();
    return (data?.programs as unknown as { slug: string } | null)?.slug ?? null;
  } catch {
    return null;
  }
}

async function applyTrackOverrides(program: ProgramConfig): Promise<ProgramConfig> {
  // Dynamic programs have all track data built from DB rows already;
  // there are no TS config defaults to override.
  if (!hasTsConfigSlug(program.slug)) return program;

  // A track's override may live under a different HOME program than the one
  // currently rendering it (e.g. ai-literacy's override is stored under forte).
  // The per-request map holds every program's overrides, so names/dates
  // reflect the DB on every surface (catalog, admin home, sidebar, preview),
  // not just the program that owns the override row.
  const overridesBySlug = await fetchAllOverrides();
  const ownOverrides =
    overridesBySlug.get(program.slug) ?? new Map<string, TrackOverrideRow>();

  // Prefer a track's home-program override; fall back to this program's own
  // override row (covers tracks whose override is stored under the umbrella).
  const overrideForTrack = (slug: string): TrackOverrideRow | undefined => {
    const home = getHomeProgramForTrack(slug);
    const homeMap = home ? overridesBySlug.get(home.slug) : undefined;
    return homeMap?.get(slug) ?? ownOverrides.get(slug);
  };

  const existingSlugs = new Set(program.tracks.map((t) => t.slug));
  // Builder-created courses are track_overrides rows with NO TS config entry.
  // Append them as fully DB-sourced tracks. We only append genuine builder
  // courses (getHomeProgramForTrack === null) — overrides for TS-config tracks
  // are merged above, not appended, so their config isn't stripped.
  const seen = new Set(existingSlugs);
  const extraTracks: TrackConfig[] = [];
  const collectBuilders = (map: Map<string, TrackOverrideRow>) => {
    for (const o of map.values()) {
      if (seen.has(o.track_slug)) continue;
      if (getHomeProgramForTrack(o.track_slug)) continue; // TS-config track, skip
      seen.add(o.track_slug);
      extraTracks.push(buildTrackFromOverride(o));
    }
  };
  collectBuilders(ownOverrides);

  return {
    ...program,
    tracks: [
      ...program.tracks.map((t) => mergeTrack(t, overrideForTrack(t.slug))),
      ...extraTracks,
    ],
  };
}

function mergeTrack(
  config: TrackConfig,
  override: TrackOverrideRow | undefined,
): TrackConfig {
  if (!override) return config;
  return {
    ...config,
    name: override.name ?? config.name,
    shortName: override.short_name ?? config.shortName,
    description: override.description ?? config.description,
    instructor: override.instructor ?? config.instructor,
    startDate: override.start_date ?? config.startDate,
    kickoffTimeUtc: toIsoInstant(override.kickoff_time_utc) ?? config.kickoffTimeUtc,
    companionOf: override.companion_of ?? config.companionOf,
    coverImageUrl: override.cover_image_url ?? config.coverImageUrl,
    totalWeeks: override.total_weeks ?? config.totalWeeks,
    // Trimmed: a stray space ("Week ") printed "Week  2" and broke label matching.
    unitLabel: override.unit_label?.trim() || config.unitLabel,
    sessionsPerWeek: override.sessions_per_week ?? config.sessionsPerWeek,
    lastSessionDayOffset:
      override.last_session_day_offset ?? config.lastSessionDayOffset,
    sessionTimes: override.session_times ?? config.sessionTimes,
    weekSummaries: override.week_summaries ?? config.weekSummaries,
    defaultReflectionPrompts:
      override.default_reflection_prompts ?? config.defaultReflectionPrompts,
    submissionsEnabled:
      override.submissions_enabled ?? config.submissionsEnabled,
    reflectionsEnabled:
      override.reflections_enabled ?? config.reflectionsEnabled,
    exitSurveyEnabled:
      override.exit_survey_enabled ?? config.exitSurveyEnabled,
    staffCohort: override.staff_cohort ?? config.staffCohort,
    sequentialGating: override.sequential_gating ?? config.sequentialGating,
    phase: (override.phase as TrackConfig["phase"] | null) ?? config.phase,
    officeHours: override.office_hours ?? config.officeHours,
    selfPaced: override.self_paced ?? config.selfPaced,
  };
}

// Resolves the current program's database UUID. Cached per request so the
// layout, page, and any action that needs the FK share one roundtrip.
export const getProgramId = cache(async (): Promise<string> => {
  const program = await resolveBaseProgram();
  const svc = createServiceClient();
  const { data, error } = await svc
    .from("programs")
    .select("id")
    .eq("slug", program.slug)
    .single();
  if (error || !data) throw new Error(`Program not found: ${program.slug}`);
  return data.id;
});
