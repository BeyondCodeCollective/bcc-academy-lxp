import { createServiceClient } from "@/lib/supabase/server";
import { stateFromZip } from "@/lib/zip-to-state";
import type { LocationRollupRow } from "@/lib/analytics/locations-rollup";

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
      programs: Array.from(e.programs.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  return { states, totalParticipants: participants.length, withZip };
}

/** Same shape from the nightly rows; the state "" rows count toward the total only. */
export function locationsFromRollup(
  rows: LocationRollupRow[],
  programNameById: Map<string, string>,
): LocationsData {
  const byState = new Map<string, { count: number; programs: Map<string, number> }>();
  let total = 0;
  let withZip = 0;
  for (const r of rows) {
    total += r.learners;
    if (!r.state) continue;
    withZip += r.learners;
    const entry = byState.get(r.state) ?? { count: 0, programs: new Map() };
    entry.count += r.learners;
    const name = programNameById.get(r.program_id) ?? "Unknown";
    entry.programs.set(name, (entry.programs.get(name) ?? 0) + r.learners);
    byState.set(r.state, entry);
  }
  const states = Array.from(byState.entries())
    .map(([code, e]) => ({
      code,
      count: e.count,
      programs: Array.from(e.programs.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  return { states, totalParticipants: total, withZip };
}

type RollupClient = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Latest nightly rows for the hub programs, or null (no snapshot, table not applied yet). */
export async function readLocationsRollup(
  client: RollupClient,
  programNameById: Map<string, string>,
): Promise<LocationsData | null> {
  const ids = Array.from(programNameById.keys());
  if (ids.length === 0) return null;
  const { data: latest, error: lErr } = await client
    .from("analytics_location_daily")
    .select("snapshot_date")
    .in("program_id", ids)
    .order("snapshot_date", { ascending: false })
    .limit(1);
  if (lErr || !latest || latest.length === 0) return null;
  const { data, error } = await client
    .from("analytics_location_daily")
    .select("program_id, state, learners")
    .in("program_id", ids)
    .eq("snapshot_date", latest[0].snapshot_date);
  if (error || !data) return null;
  return locationsFromRollup(data as LocationRollupRow[], programNameById);
}

export async function getLocationsData(): Promise<LocationsData> {
  const svc = createServiceClient();
  const { data: programs } = await svc.from("programs").select("id, slug, name").in("slug", HUB_SLUGS);
  const programNameById = new Map((programs ?? []).map((p) => [p.id as string, p.name as string]));
  const fromRollup = await readLocationsRollup(svc as never, programNameById);
  if (fromRollup) return fromRollup;
  const { data: students } = await svc
    .from("students")
    .select("zip, program_id, is_test, is_staff")
    .in("program_id", Array.from(programNameById.keys()));
  return rollUpLocations((students ?? []) as ZipRow[], programNameById);
}
