import type { LibrarySeries, LibraryVideo, ProgressRow } from "./data";

/** Code Along series get their own page look. Matched by category, or by the slug prefix. */
export function isCodeAlong(s: Pick<LibrarySeries, "slug" | "category">): boolean {
  return s.category === "Code Along" || s.slug.startsWith("code-along");
}

export type PartState = "watched" | "next" | "todo";

/**
 * Where "Start watching" and "Continue" should land: the first unwatched part, part 1 when
 * nothing is watched, and part 1 again when every part is watched. Null only for an empty series.
 */
export function startTarget(s: LibrarySeries, progress: Map<string, ProgressRow>): { video: LibraryVideo; index: number; watched: number; done: boolean } | null {
  if (s.videos.length === 0) return null;
  const watched = s.videos.filter((v) => progress.get(v.id)?.watched).length;
  const i = s.videos.findIndex((v) => !progress.get(v.id)?.watched);
  const index = i === -1 ? 0 : i;
  return { video: s.videos[index], index, watched, done: i === -1 };
}

/** Per-part state for the series page: watched, the one up next, or not started. */
export function partStates(s: LibrarySeries, progress: Map<string, ProgressRow>): PartState[] {
  const t = startTarget(s, progress);
  return s.videos.map((v, i) => (progress.get(v.id)?.watched ? "watched" : t && !t.done && i === t.index ? "next" : "todo"));
}

/** The one main button on the series page: Start episode 1, Continue episode N, or Watch again. */
export function mainCtaLabel(t: { index: number; watched: number; done: boolean }): string {
  if (t.done) return "Watch again";
  return t.watched === 0 ? "Start episode 1" : `Continue episode ${t.index + 1}`;
}
