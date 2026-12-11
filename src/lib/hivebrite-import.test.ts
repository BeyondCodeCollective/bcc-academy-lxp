import { describe, expect, it } from "vitest";
import { mapRow as rawMapRow } from "../../scripts/lib/hivebrite-events.mjs";

type Mapped = { row: Record<string, unknown> };
const mapRow = rawMapRow as unknown as (r: Record<string, string>, o: { programId: string; draft?: boolean; now?: number }) => Mapped;

const row = { title: "Rock, Paper, Python!", start: "2026-12-12T10:00:00-08:00", end: "2026-12-12T12:00:00-08:00", timezone: "America/Los_Angeles", format: "virtual", register_url: "https://community.wearebgc.org/events/306220/registration", cover_image_url: "https://cdn.example/a.webp" };

describe("mapRow (Hivebrite import)", () => {
  it("imports as draft with source_url when asked", () => {
    const { row: r } = mapRow(row, { programId: "p", draft: true, now: 0 });
    expect(r.status).toBe("draft");
    expect(r.source_url).toBe(row.register_url);
    expect(r.source).toBe("hivebrite");
  });
  it("without draft, future is open and past is closed", () => {
    expect(mapRow(row, { programId: "p", now: 0 }).row.status).toBe("open");
    expect(mapRow(row, { programId: "p", now: Date.parse("2027-01-01") }).row.status).toBe("closed");
  });
  it("omits source columns when no register URL, so the insert works before the migration", () => {
    const { row: r } = mapRow({ ...row, register_url: "" }, { programId: "p", now: 0 });
    expect("source_url" in r).toBe(false);
  });
});
