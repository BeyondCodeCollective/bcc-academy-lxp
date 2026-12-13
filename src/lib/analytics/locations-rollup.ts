import { stateFromZip } from "@/lib/zip-to-state";

/** One nightly row: participants of a program living in a state ("" = no usable ZIP). */
export type LocationRollupRow = { program_id: string; state: string; learners: number };

type StudentZip = { zip: string | null; program_id: string; is_test: boolean | null; is_staff: boolean | null };

/** Counts participants (not test, not staff) per program and state. Aggregates only. */
export function buildLocationRollup(students: StudentZip[]): LocationRollupRow[] {
  const counts = new Map<string, LocationRollupRow>();
  for (const s of students) {
    if (s.is_test || s.is_staff) continue;
    const state = stateFromZip(s.zip) ?? "";
    const key = `${s.program_id}|${state}`;
    const row = counts.get(key) ?? { program_id: s.program_id, state, learners: 0 };
    row.learners++;
    counts.set(key, row);
  }
  return Array.from(counts.values());
}
