export type HiddenCourse = { slug: string; name: string };

/** Public enrollment link for one course. */
export function courseJoinUrl(programSlug: string, trackSlug: string): string {
  return `https://bccacademy.io/join/${programSlug}?track=${trackSlug}`;
}

/**
 * The hidden courses a program owns, name-sorted. Catalyst aggregates other
 * programs' tracks, so a track belongs to Catalyst only when it has no other
 * home (`homeSlugFor` returns undefined) or its home is Catalyst itself.
 */
export function hiddenCoursesFor(
  programSlug: string,
  tracks: { slug: string; name: string }[],
  hidden: ReadonlySet<string>,
  homeSlugFor: (trackSlug: string) => string | undefined,
): HiddenCourse[] {
  return tracks
    .filter((t) => hidden.has(t.slug))
    .filter((t) => {
      if (programSlug !== "catalyst") return true;
      const home = homeSlugFor(t.slug);
      return !home || home === "catalyst";
    })
    .map((t) => ({ slug: t.slug, name: t.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
