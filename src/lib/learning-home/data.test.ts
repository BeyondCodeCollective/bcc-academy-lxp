import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => ({}) }));
vi.mock("@/lib/programs/brand", () => ({ programIdsForBrand: async () => [] }));
vi.mock("@/lib/events-directory", () => ({ DEFAULT_LIMIT: 10, eventCardHref: () => "/", queryEvents: async () => ({ rows: [] }) }));
vi.mock("@/lib/events-server", () => ({ dateTbcIds: async () => new Set() }));

import { continueFromLibrary, startedOnly, whenLine } from "./data";

const base = { timezone: "America/New_York", location: null, join_url: null };

describe("whenLine", () => {
  it("shows the date range for a month-long event with no real start time", () => {
    const line = whenLine({ ...base, starts_at: "2027-01-01T05:00:00Z", ends_at: "2027-02-01T05:00:00Z" }, false);
    expect(line).toBe("Jan 1 to Feb 1");
    expect(line).not.toMatch(/AM|PM/);
  });
  it("shows 'Week of' for a one-week event", () => {
    expect(whenLine({ ...base, starts_at: "2027-01-18T05:00:00Z", ends_at: "2027-01-25T05:00:00Z" }, false)).toBe("Week of Jan 18");
  });
  it("keeps timed events as they are", () => {
    expect(whenLine({ ...base, starts_at: "2027-01-15T17:00:00Z", ends_at: "2027-01-15T18:00:00Z", location: "Online" }, false)).toBe("Friday · 12:00 PM EST · Online");
  });
});

describe("startedOnly", () => {
  it("drops rows that were only opened", () => {
    const p = new Map([
      ["a", { video_id: "a", watched: false, last_opened_at: "2026-12-01T00:00:00Z" }],
      ["b", { video_id: "b", watched: true, last_opened_at: "2026-12-02T00:00:00Z" }],
    ]);
    expect([...startedOnly(p).keys()]).toEqual(["b"]);
  });
});

describe("continueFromLibrary", () => {
  const vid = (id: string, position: number) => ({ id, position, title: id, slug: id }) as never;
  const ser = (id: string, n: number) => ({ id, slug: id, title: id, videos: Array.from({ length: n }, (_, i) => vid(`${id}${i}`, i + 1)) }) as never;
  const row = (id: string, at: string) => [id, { video_id: id, watched: true, last_opened_at: at }] as const;
  it("lists every started, unfinished series, most recent first, and skips finished ones", () => {
    const started = new Map([row("a0", "2026-12-01T00:00:00Z"), row("b0", "2026-12-05T00:00:00Z"), row("c0", "2026-12-03T00:00:00Z")]);
    const out = continueFromLibrary([ser("a", 3), ser("b", 3), ser("c", 1), ser("d", 2)], started);
    expect(out.map((i) => i.title)).toEqual(["b", "a"]);
    expect(out[0].where).toBe("1 of 3 watched · Next: episode 2");
  });
});
