// Pure rollup behind the Overview strip at the top of Admin > Analytics:
// learner and alumni totals plus the phase and per-track breakdowns. "Active"
// and "engaged" are not here on purpose: the Engagement trends row and the
// activation funnel below already answer those. Inputs are the rows
// fetchAllInsightsData returns.

type Enrollment = { student_id: string | null; track_slug: string | null };

export type OverviewInput = {
  students: { id: string }[];
  studentTracks: Enrollment[];
  alumni: { email: string | null }[];
  /** slug -> display name */
  trackNames: Map<string, string>;
  /** slug -> phase (foundation | core | workshop | exit) */
  trackPhases: Map<string, string>;
};

export type OverviewSummary = {
  totalStudents: number;
  alumniCount: number;
  trackData: { label: string; value: number }[];
  trackCount: number;
  phaseData: { key: string; value: number }[];
};

const PHASE_ORDER = ["foundation", "core", "workshop", "exit"];

export function computeOverviewSummary(i: OverviewInput): OverviewSummary {
  // Only real learners count: enrollment rows for staff or QA accounts must
  // never inflate per-track or phase totals.
  const studentIds = new Set(i.students.map((s) => s.id));

  // One person enrolled in several historical tracks is one alum.
  const alumni = new Set(i.alumni.map((a) => (a.email || "").toLowerCase()).filter(Boolean));

  const byTrack = new Map<string, Set<string>>();
  const phasePairs = new Set<string>();
  for (const r of i.studentTracks) {
    if (!r.student_id || !r.track_slug || !studentIds.has(r.student_id)) continue;
    const set = byTrack.get(r.track_slug) ?? new Set<string>();
    set.add(r.student_id);
    byTrack.set(r.track_slug, set);
    // A student in two core tracks counts once toward Core.
    phasePairs.add(`${r.student_id}::${i.trackPhases.get(r.track_slug) ?? "other"}`);
  }

  const trackData = [...byTrack.entries()]
    .map(([slug, set]) => ({ label: i.trackNames.get(slug) ?? slug, value: set.size }))
    .sort((a, b) => b.value - a.value);

  const phaseCounts = new Map<string, number>();
  for (const pair of phasePairs) {
    const phase = pair.split("::")[1];
    phaseCounts.set(phase, (phaseCounts.get(phase) ?? 0) + 1);
  }
  const rank = (k: string) => (PHASE_ORDER.indexOf(k) === -1 ? PHASE_ORDER.length : PHASE_ORDER.indexOf(k));
  const phaseData = [...phaseCounts.entries()]
    .map(([key, value]) => ({ key, value }))
    .sort((a, b) => rank(a.key) - rank(b.key));

  return {
    totalStudents: i.students.length,
    alumniCount: alumni.size,
    trackData,
    trackCount: byTrack.size,
    phaseData,
  };
}

/**
 * The same OverviewSummary, from the nightly rollup instead of live rows. The
 * parity test builds both from one fixture and asserts they are equal.
 */
export function overviewFromRollup(
  r: { totalStudents: number; alumniCount: number; phaseCounts: Record<string, number>; courses: { slug: string; enrolled: number }[] },
  trackNames: Map<string, string>,
): OverviewSummary {
  const trackData = r.courses
    .filter((c) => c.enrolled > 0)
    .map((c) => ({ label: trackNames.get(c.slug) ?? c.slug, value: c.enrolled }))
    .sort((a, b) => b.value - a.value);
  const rank = (k: string) => (PHASE_ORDER.indexOf(k) === -1 ? PHASE_ORDER.length : PHASE_ORDER.indexOf(k));
  const phaseData = Object.entries(r.phaseCounts)
    .filter(([, value]) => value > 0)
    .map(([key, value]) => ({ key, value }))
    .sort((a, b) => rank(a.key) - rank(b.key));
  return { totalStudents: r.totalStudents, alumniCount: r.alumniCount, trackData, trackCount: trackData.length, phaseData };
}
