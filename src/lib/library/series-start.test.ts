import { describe, expect, it } from "vitest";
import type { LibrarySeries, ProgressRow } from "./data";
import { isCodeAlong, mainCtaLabel, partStates, startTarget } from "./series-start";

const vid = (id: string, position: number) => ({ id, provider: "youtube" as const, source: id, slug: id, title: id, channel_name: null, thumbnail_url: null, description: null, resources: [], position });
const mk = (ids: string[], slug = "s", category = "X"): LibrarySeries => ({ id: slug, slug, category, platform: "p", title: slug, description: null, position: 0, hidden: false, videos: ids.map((v, i) => vid(v, i + 1)) });
const watched = (...ids: string[]) => new Map<string, ProgressRow>(ids.map((id) => [id, { video_id: id, watched: true, last_opened_at: "2026-12-01T00:00:00Z" }]));

describe("startTarget", () => {
  const s = mk(["v1", "v2", "v3", "v4"]);
  it("is part 1 with nothing watched, and for a signed-out visitor", () => {
    expect(startTarget(s, new Map())).toMatchObject({ video: { id: "v1" }, index: 0, watched: 0, done: false });
  });
  it("is the first unwatched part, even when an earlier one was skipped", () => {
    expect(startTarget(s, watched("v1"))?.video.id).toBe("v2");
    expect(startTarget(s, watched("v2", "v3"))?.video.id).toBe("v1");
    expect(startTarget(s, watched("v1", "v2", "v3"))?.video.id).toBe("v4");
  });
  it("goes back to part 1 when every part is watched", () => {
    expect(startTarget(s, watched("v1", "v2", "v3", "v4"))).toMatchObject({ video: { id: "v1" }, index: 0, watched: 4, done: true });
  });
  it("ignores a started but unwatched row", () => {
    const p = new Map<string, ProgressRow>([["v1", { video_id: "v1", watched: false, last_opened_at: "2026-12-01T00:00:00Z" }]]);
    expect(startTarget(s, p)?.video.id).toBe("v1");
  });
  it("is null for an empty series", () => {
    expect(startTarget(mk([]), new Map())).toBeNull();
  });
});

describe("partStates", () => {
  const s = mk(["v1", "v2", "v3"]);
  it("marks watched, the one up next, and the rest", () => {
    expect(partStates(s, watched("v1"))).toEqual(["watched", "next", "todo"]);
    expect(partStates(s, new Map())).toEqual(["next", "todo", "todo"]);
  });
  it("has no part up next once everything is watched", () => {
    expect(partStates(s, watched("v1", "v2", "v3"))).toEqual(["watched", "watched", "watched"]);
  });
});

describe("isCodeAlong", () => {
  it("matches by category or slug prefix only", () => {
    expect(isCodeAlong({ slug: "code-along-music", category: "Code Along" })).toBe(true);
    expect(isCodeAlong({ slug: "code-along-test", category: "E2E" })).toBe(true);
    expect(isCodeAlong({ slug: "swift-basics", category: "Code Along" })).toBe(true);
    expect(isCodeAlong({ slug: "ai-engineering", category: "AI" })).toBe(false);
  });
});

describe("mainCtaLabel", () => {
  const s = mk(["v1", "v2", "v3"]);
  const label = (p: Map<string, ProgressRow>) => mainCtaLabel(startTarget(s, p)!);
  it("reads Start episode 1, Continue episode N, then Watch again", () => {
    expect(label(new Map())).toBe("Start episode 1");
    expect(label(watched("v1"))).toBe("Continue episode 2");
    expect(label(watched("v1", "v2"))).toBe("Continue episode 3");
    expect(label(watched("v1", "v2", "v3"))).toBe("Watch again");
  });
});
