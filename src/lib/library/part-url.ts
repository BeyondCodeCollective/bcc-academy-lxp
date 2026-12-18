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
