import { describe, expect, it } from "vitest";
import { isAdminRole, isLibraryLaunched } from "./access";
import { continueTarget, groupByCategory, type LibrarySeries, type ProgressRow } from "./data";

const vid = (id: string, position: number) => ({ id, youtube_id: id, title: id, channel_name: "c", description: null, resources: [], position });
const mk = (slug: string, category: string, ids: string[]): LibrarySeries => ({
  id: slug, slug, category, platform: "p", title: slug, description: null, position: 0, videos: ids.map((v, i) => vid(v, i + 1)),
});

describe("launch switch", () => {
  it("is off unless LIBRARY_LAUNCHED is exactly true", () => {
    expect(isLibraryLaunched({})).toBe(false);
    expect(isLibraryLaunched({ LIBRARY_LAUNCHED: "false" })).toBe(false);
    expect(isLibraryLaunched({ LIBRARY_LAUNCHED: "1" })).toBe(false);
    expect(isLibraryLaunched({ LIBRARY_LAUNCHED: " TRUE " })).toBe(true);
  });
  it("treats only admin roles as admins", () => {
    expect(isAdminRole("admin", null)).toBe(true);
    expect(isAdminRole("super_admin", null)).toBe(true);
    expect(isAdminRole("student", "someone@example.com")).toBe(false);
    expect(isAdminRole(null, null)).toBe(false);
  });
});

describe("catalog helpers", () => {
  it("groups by category in first-seen order", () => {
    const g = groupByCategory([mk("a", "X", ["1"]), mk("b", "Y", ["2"]), mk("c", "X", ["3"])]);
    expect(g.map((x) => [x.category, x.series.length])).toEqual([["X", 2], ["Y", 1]]);
  });
  it("continues at the next unwatched video after the last one opened", () => {
    const s = mk("a", "X", ["v1", "v2", "v3"]);
    const p = new Map<string, ProgressRow>([
      ["v1", { video_id: "v1", watched: true, last_opened_at: "2026-12-01T00:00:00Z" }],
      ["v2", { video_id: "v2", watched: true, last_opened_at: "2026-12-02T00:00:00Z" }],
    ]);
    expect(continueTarget([s], p)?.video.id).toBe("v3");
  });
  it("re-opens the last video when it is not finished, and nothing when a series is done", () => {
    const s = mk("a", "X", ["v1", "v2"]);
    const open = new Map<string, ProgressRow>([["v2", { video_id: "v2", watched: false, last_opened_at: "2026-12-02T00:00:00Z" }]]);
    expect(continueTarget([s], open)?.video.id).toBe("v2");
    const done = new Map<string, ProgressRow>([
      ["v1", { video_id: "v1", watched: true, last_opened_at: "2026-12-01T00:00:00Z" }],
      ["v2", { video_id: "v2", watched: true, last_opened_at: "2026-12-02T00:00:00Z" }],
    ]);
    expect(continueTarget([s], done)).toBeNull();
  });
});
