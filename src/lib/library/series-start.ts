import type { LibrarySeries, LibraryVideo, ProgressRow } from "./data";

/**
 * Where a series card and the series URL should land: the first unwatched part, part 1 when
 * nothing is watched, and part 1 again when every part is watched. Null only for an empty series.
 */
export function startTarget(s: LibrarySeries, progress: Map<string, ProgressRow>): { video: LibraryVideo; index: number; watched: number; done: boolean } | null {
  if (s.videos.length === 0) return null;
  const watched = s.videos.filter((v) => progress.get(v.id)?.watched).length;
  const i = s.videos.findIndex((v) => !progress.get(v.id)?.watched);
  const index = i === -1 ? 0 : i;
  return { video: s.videos[index], index, watched, done: i === -1 };
}
