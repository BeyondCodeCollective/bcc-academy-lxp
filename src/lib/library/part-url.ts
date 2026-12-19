import type { LibrarySeries, LibraryVideo } from "./data";

// Episode URLs read /library/<series>/part-<n>, n = the video's place in the series list.
// Progress stays keyed on the video id; the page maps part-n back to it.
type SeriesRef = Pick<LibrarySeries, "slug" | "videos">;

export function partHref(series: SeriesRef, v: Pick<LibraryVideo, "id" | "slug">): string {
  const i = series.videos.findIndex((x) => x.id === v.id);
  // A video outside its own series cannot happen; the old slug URL still redirects if it does.
  return i < 0 ? `/library/${series.slug}/${v.slug}` : `/library/${series.slug}/part-${i + 1}`;
}

/** "part-3" -> index 2, null for anything else (including part-0 and leading zeros). */
export function parsePartParam(param: string): number | null {
  const m = /^part-([1-9]\d*)$/.exec(param);
  return m ? Number(m[1]) - 1 : null;
}

/**
 * Whether a /library/... path points at something real: the index, an existing series, or an
 * existing part of one (old video-slug links count, the page redirects them). Anything with more
 * segments than that does not exist. Used before the loading skeleton streams, so a missing page
 * answers 404 instead of a 200 shell with a not-found body.
 */
export function libraryPathExists(pathname: string, series: { slug: string; videos: { slug: string }[] }[]): boolean {
  const segs = pathname.split("/").filter(Boolean);
  if (segs[0] !== "library" || segs.length === 1) return true;
  if (segs.length > 3) return false;
  const s = series.find((x) => x.slug === segs[1]);
  if (!s) return false;
  if (segs.length === 2) return true;
  const idx = parsePartParam(segs[2]);
  return idx !== null ? idx < s.videos.length : s.videos.some((v) => v.slug === segs[2]);
}
