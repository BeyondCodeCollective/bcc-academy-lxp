import { createServiceClient } from "@/lib/supabase/server";
import { stateFromZip } from "@/lib/zip-to-state";

// Participant locations across the Catalyst hub programs (Catalyst + Beyond
// the Game + Beyond Code Centers), derived from the ZIPs collected by surveys
// and enrollment forms. Forte and BGC are standalone and intentionally excluded
// (same boundary as the Catalyst aggregation everywhere else).
const HUB_SLUGS = ["catalyst", "atg", "beyond-code-centers"];

export type LocationStateRow = {
  code: string;
  count: number;
  programs: { name: string; count: number }[];
};

export type LocationsData = {
  states: LocationStateRow[];
  totalParticipants: number;
  withZip: number;
};

type ZipRow = { zip: string | null; program_id: string; is_test: boolean | null; is_staff: boolean | null };

/** Pure roll-up, split out so the counting rules are testable. */
export function rollUpLocations(
  students: ZipRow[],
  programNameById: Map<string, string>,
): LocationsData {
  const participants = students.filter((s) => !s.is_test && !s.is_staff);
  const byState = new Map<string, { count: number; programs: Map<string, number> }>();
  let withZip = 0;
  for (const s of participants) {
    const state = stateFromZip(s.zip);
    if (!state) continue;
    withZip++;
    const entry = byState.get(state) ?? { count: 0, programs: new Map() };
    entry.count++;
    const name = programNameById.get(s.program_id) ?? "Unknown";
    entry.programs.set(name, (entry.programs.get(name) ?? 0) + 1);
    byState.set(state, entry);
  }
  const states = Array.from(byState.entries())
    .map(([code, e]) => ({
      code,
      count: e.count,
      programs: Array.from(e.programs.entries()).map(([name, count]) => ({ name, count })),
    }))
    .sort((a, b) => b.count - a.count);
  return { states, totalParticipants: participants.length, withZip };
}

export async function getLocationsData(): Promise<LocationsData> {
  const svc = createServiceClient();
  const { data: programs } = await svc.from("programs").select("id, slug, name").in("slug", HUB_SLUGS);
  const programNameById = new Map((programs ?? []).map((p) => [p.id as string, p.name as string]));
  const { data: students } = await svc
    .from("students")
    .select("zip, program_id, is_test, is_staff")
    .in("program_id", Array.from(programNameById.keys()));
  return rollUpLocations((students ?? []) as ZipRow[], programNameById);
}
