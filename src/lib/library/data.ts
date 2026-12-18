import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/library/access";
import { partHref } from "@/lib/library/part-url";
import { cleanChecklist, normalizeChecked, safeCodeUrl } from "@/lib/library/steps";

// Library catalog and progress reads. Catalog tables are public-read under RLS, progress is
// owner-only, so everything here goes through the user's own client.

export type LibraryVideo = {
  id: string;
  provider: "youtube" | "file" | "mux";
  source: string;
  slug: string;
  title: string;
  /** Outside creator credit. Null for BCC-made videos. */
  channel_name: string | null;
  thumbnail_url: string | null;
  description: string | null;
  resources: { label: string; url: string }[];
  position: number;
};

export type LibrarySeries = {
  id: string;
  slug: string;
  category: string;
  platform: string;
  title: string;
  description: string | null;
  position: number;
  /** Admin-only until launched. */
  hidden: boolean;
  videos: LibraryVideo[];
};

export type ProgressRow = { video_id: string; watched: boolean; last_opened_at: string };

/** Poster image for a video: an explicit thumbnail_url wins, else the provider's own, else none. */
export function thumbUrl(v: Pick<LibraryVideo, "provider" | "source" | "thumbnail_url">): string | null {
  if (v.thumbnail_url) return v.thumbnail_url;
  if (v.provider === "youtube") return `https://i.ytimg.com/vi/${v.source}/hqdefault.jpg`;
  if (v.provider === "mux") return `https://image.mux.com/${v.source}/thumbnail.jpg`;
  return null;
}

/** Where to credit the creator, only when there is an outside creator. */
export function creditUrl(v: Pick<LibraryVideo, "provider" | "source" | "channel_name">): string | null {
  return v.channel_name && v.provider === "youtube" ? `https://www.youtube.com/watch?v=${v.source}` : null;
}

export function videoHref(series: Pick<LibrarySeries, "slug" | "videos">, v: Pick<LibraryVideo, "id" | "slug">): string {
  return partHref(series, v);
}

function cleanResources(raw: unknown): { label: string; url: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r) => {
    const o = r as { label?: unknown; url?: unknown };
    if (typeof o?.label !== "string" || typeof o?.url !== "string") return [];
    // Resource links are admin-entered; only ever render web links.
    return /^https?:\/\//i.test(o.url) ? [{ label: o.label, url: o.url }] : [];
  });
}

export const getLibrary = cache(async (): Promise<LibrarySeries[]> => {
  const supabase = await createClient();
  const [{ data: series }, { data: videos }] = await Promise.all([
    supabase.from("library_series").select("id, slug, category, platform, title, description, position, hidden").order("position"),
    supabase
      .from("library_videos")
      .select("id, series_id, provider, source, slug, title, channel_name, thumbnail_url, description, resources, position")
      .order("position"),
  ]);
  const bySeries = new Map<string, LibraryVideo[]>();
  for (const v of videos ?? []) {
    const list = bySeries.get(v.series_id) ?? [];
    list.push({ ...v, provider: v.provider as LibraryVideo["provider"], resources: cleanResources(v.resources) });
    bySeries.set(v.series_id, list);
  }
  // A hidden series is for admins only, even after the Library launches.
  const ctx = await getSessionContext();
  const admin = Boolean(ctx && isAdminRole(ctx.student?.role, ctx.userEmail));
  return (series ?? []).filter((s) => admin || !s.hidden).map((s) => ({ ...s, hidden: s.hidden === true, videos: bySeries.get(s.id) ?? [] }));
});

export type LibraryStep = {
  id: string;
  position: number;
  title: string;
  body: string | null;
  start_seconds: number;
  checklist: string[];
  code_url: string | null;
  /** Snippet to paste into Xcode. Null when the step has none. */
  code: string | null;
  code_language: string;
};

export type StepProgress = { checked: number[]; done: boolean };

/** The steps of one video in order. Empty for a plain video. */
export async function getSteps(videoId: string): Promise<LibraryStep[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("library_steps").select("id, position, title, body, start_seconds, checklist, code_url, code, code_language").eq("video_id", videoId).order("position");
  return (data ?? []).map((r) => ({ ...r, checklist: cleanChecklist(r.checklist), code_url: safeCodeUrl(r.code_url), code: typeof r.code === "string" && r.code.trim() ? r.code : null, code_language: r.code_language ?? "swift" }));
}

export async function getStepProgress(userId: string | null, steps: LibraryStep[]): Promise<Map<string, StepProgress>> {
  if (!userId || steps.length === 0) return new Map();
  const supabase = await createClient();
  const { data } = await supabase.from("library_step_progress").select("step_id, checked, done").eq("student_id", userId).in("step_id", steps.map((s) => s.id));
  const lengths = new Map(steps.map((s) => [s.id, s.checklist.length]));
  return new Map((data ?? []).map((r) => [r.step_id, { checked: normalizeChecked(r.checked, lengths.get(r.step_id) ?? 0), done: r.done === true }]));
}

export async function getProgress(userId: string | null): Promise<Map<string, ProgressRow>> {
  if (!userId) return new Map();
  const supabase = await createClient();
  const { data } = await supabase.from("library_progress").select("video_id, watched, last_opened_at").eq("student_id", userId);
  return new Map((data ?? []).map((r) => [r.video_id, r]));
}

/** Series grouped by category, in the order the first series of each category appears. */
export function groupByCategory(series: LibrarySeries[]): { category: string; series: LibrarySeries[] }[] {
  const out: { category: string; series: LibrarySeries[] }[] = [];
  for (const s of series) {
    let g = out.find((x) => x.category === s.category);
    if (!g) out.push((g = { category: s.category, series: [] }));
    g.series.push(s);
  }
  return out;
}

export function watchedCount(s: LibrarySeries, progress: Map<string, ProgressRow>): number {
  return s.videos.filter((v) => progress.get(v.id)?.watched).length;
}

/** First unwatched video in order, or null when the series is finished (or empty). */
export function nextUnwatched(s: LibrarySeries, progress: Map<string, ProgressRow>): LibraryVideo | null {
  return s.videos.find((v) => !progress.get(v.id)?.watched) ?? null;
}

/**
 * "Continue where you left off": the series of the most recently opened video that still has
 * something unwatched, pointing at that video if it is unwatched, else the next unwatched one.
 */
export function continueTarget(series: LibrarySeries[], progress: Map<string, ProgressRow>): { series: LibrarySeries; video: LibraryVideo } | null {
  const opened = [...progress.values()].sort((a, b) => b.last_opened_at.localeCompare(a.last_opened_at));
  for (const p of opened) {
    const s = series.find((x) => x.videos.some((v) => v.id === p.video_id));
    if (!s) continue;
    const current = s.videos.find((v) => v.id === p.video_id)!;
    const video = p.watched ? s.videos.find((v) => v.position > current.position && !progress.get(v.id)?.watched) ?? nextUnwatched(s, progress) : current;
    if (video) return { series: s, video };
  }
  return null;
}
