import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

// Library catalog and progress reads. Catalog tables are public-read under RLS, progress is
// owner-only, so everything here goes through the user's own client.

export type LibraryVideo = {
  id: string;
  youtube_id: string;
  title: string;
  channel_name: string;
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
  videos: LibraryVideo[];
};

export type ProgressRow = { video_id: string; watched: boolean; last_opened_at: string };

export function thumbUrl(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
}

export function embedUrl(youtubeId: string): string {
  return `https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0&modestbranding=1`;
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
    supabase.from("library_series").select("id, slug, category, platform, title, description, position").order("position"),
    supabase
      .from("library_videos")
      .select("id, series_id, youtube_id, title, channel_name, description, resources, position")
      .order("position"),
  ]);
  const bySeries = new Map<string, LibraryVideo[]>();
  for (const v of videos ?? []) {
    const list = bySeries.get(v.series_id) ?? [];
    list.push({ ...v, resources: cleanResources(v.resources) });
    bySeries.set(v.series_id, list);
  }
  return (series ?? []).map((s) => ({ ...s, videos: bySeries.get(s.id) ?? [] }));
});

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
