import { describe, expect, it } from "vitest";
import { buildLocationRollup } from "@/lib/analytics/locations-rollup";
import { locationsFromRollup, rollUpLocations } from "./locations-data";

const names = new Map([
  ["p1", "Beyond the Game"],
  ["p2", "Beyond Code Centers"],
]);

// Georgia, Georgia, California, Georgia (other program), no ZIP, junk ZIP,
// plus a test login and a staff member who must not count.
const students = [
  { zip: "30303", program_id: "p1", is_test: false, is_staff: false },
  { zip: "30310", program_id: "p1", is_test: false, is_staff: false },
  { zip: "90210", program_id: "p1", is_test: false, is_staff: false },
  { zip: "30303", program_id: "p2", is_test: false, is_staff: false },
  { zip: null, program_id: "p2", is_test: false, is_staff: false },
  { zip: "00000", program_id: "p2", is_test: false, is_staff: false },
  { zip: "30303", program_id: "p1", is_test: true, is_staff: false },
  { zip: "10001", program_id: "p2", is_test: false, is_staff: true },
];

describe("locations rollup parity", () => {
  it("rollup rows reproduce the live counts exactly", () => {
    const live = rollUpLocations(students, names);
    const rolled = locationsFromRollup(buildLocationRollup(students), names);
    expect(rolled).toEqual(live);
    expect(live.totalParticipants).toBe(6);
    expect(live.states[0].code).toBe("GA");
  });

  it("stores aggregates only", () => {
    for (const row of buildLocationRollup(students)) {
      expect(Object.keys(row).sort()).toEqual(["learners", "program_id", "state"]);
    }
  });
});

describe("readLocationsRollup", () => {
  const client = (latest: unknown, rows: unknown) => ({
    from: () => {
      let phase = 0;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "in", "order", "limit", "eq"]) q[m] = () => q;
      q.then = (ok: (v: unknown) => unknown) => ok(phase++ === 0 ? latest : rows);
      return q;
    },
  });

  it("returns null with no snapshot or when the table is missing", async () => {
    const { readLocationsRollup } = await import("./locations-data");
    expect(await readLocationsRollup(client({ data: [] }, {}) as never, names)).toBeNull();
    expect(await readLocationsRollup(client({ data: null, error: { message: "no table" } }, {}) as never, names)).toBeNull();
  });
});
