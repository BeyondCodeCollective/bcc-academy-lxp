import { describe, expect, it } from "vitest";
import { mapRow, parseCsv, parseExport, parseWhen } from "../../scripts/lib/hivebrite-events.mjs";

const NOW = Date.parse("2027-01-10T12:00:00Z");

describe("hivebrite importer mapping (dry-run logic)", () => {
  it("maps a future online event", () => {
    const { row } = mapRow(
      { Title: "Code Night", Description: "Learn", "Start Date": "2027-01-15 18:00", "End Date": "2027-01-15 20:00", online: "yes", Categories: "Family; Career", Image: "https://cdn.example.com/a.jpg", Organizer: "BGC" },
      { programId: "p1", now: NOW },
    );
    expect(row).toMatchObject({
      program_id: "p1",
      slug: "code-night-2027-01-15",
      starts_at: "2027-01-15T23:00:00.000Z",
      ends_at: "2027-01-16T01:00:00.000Z",
      format: "virtual",
      categories: ["Family", "Career"],
      cover_image_url: "https://cdn.example.com/a.jpg",
      organizer_name: "BGC",
      status: "open",
    });
  });

  it("imports past events as closed and keeps a physical location in person", () => {
    const { row } = mapRow({ name: "Old", start: "2026-03-01T10:00:00Z", location: "Atlanta" }, { programId: "p1", now: NOW });
    expect(row).toMatchObject({ status: "closed", format: "in_person", location: "Atlanta" });
  });

  it("rejects rows it cannot read and non-https covers", () => {
    expect(mapRow({ start: "2027-01-01" }, { programId: "p1" }).error).toMatch(/title/);
    expect(mapRow({ title: "X", start: "soon" }, { programId: "p1" }).error).toMatch(/start/);
    expect(mapRow({ title: "X", start: "2027-01-01", image: "http://x/a.jpg" }, { programId: "p1", now: NOW }).row?.cover_image_url).toBeNull();
  });

  it("is stable on the slug, which is what makes re-runs idempotent", () => {
    const r = { title: "Code Night", start: "2027-01-15 18:00" };
    expect(mapRow(r, { programId: "p1", now: NOW }).row?.slug).toBe(mapRow(r, { programId: "p1", now: NOW }).row?.slug);
  });

  it("parses US dates and CSV with quotes and newlines", () => {
    expect(parseWhen("1/5/2026 1:30 pm", "America/New_York")).toBe("2026-01-05T18:30:00.000Z");
    const rows = parseCsv('title,description\n"Night, Code","line1\nline2 ""q"""\n');
    expect(rows).toEqual([{ title: "Night, Code", description: 'line1\nline2 "q"' }]);
    expect(parseExport('{"events":[{"a":1}]}', "x.json")).toEqual([{ a: 1 }]);
  });
});
