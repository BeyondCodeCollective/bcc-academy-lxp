import { describe, expect, it } from "vitest";
import {
  eventCardHref,
  eventsQueryString,
  parseEventsQuery,
  plainText,
  queryEvents,
  safeSearchTerm,
  toPublicEvent,
  windowFor,
} from "./events-directory";
import type { EventRow } from "./events";

const NOW = Date.parse("2027-01-10T12:00:00Z");

const row = (over: Partial<EventRow> = {}): EventRow => ({
  id: "e1",
  program_id: "p1",
  slug: "code-night",
  title: "Code Night",
  description: "<p>Bring a <b>laptop</b>.</p>",
  starts_at: "2027-01-15T23:00:00Z",
  ends_at: null,
  timezone: "America/New_York",
  location: "Detroit",
  join_url: "https://zoom.us/j/secret",
  capacity: 10,
  max_attendees_per_registration: 5,
  status: "open",
  waitlist_enabled: true,
  show_remaining_seats: true,
  hidden_questions: [],
  offer_window_hours: 24,
  cover_image_url: "https://x.public.blob.vercel-storage.com/a.png",
  organizer_name: "BGC Detroit",
  format: "in_person",
  categories: ["Family"],
  age_min: 8,
  age_max: 17,
  ...over,
});

describe("parseEventsQuery", () => {
  it("defaults and clamps", () => {
    expect(parseEventsQuery(new URLSearchParams(""))).toEqual({ when: "upcoming", q: "", category: "", format: "", limit: 12, offset: 0 });
    const f = parseEventsQuery(new URLSearchParams("when=bogus&format=nope&limit=9999&offset=-5"));
    expect(f).toMatchObject({ when: "upcoming", format: "", limit: 50, offset: 0 });
  });
  it("accepts valid values and a higher cap for the page", () => {
    const f = parseEventsQuery({ when: "next7", format: "hybrid", category: "Career", q: " hi ", limit: "100" }, 200);
    expect(f).toMatchObject({ when: "next7", format: "hybrid", category: "Career", q: "hi", limit: 100 });
  });
});

describe("windowFor", () => {
  it("upcoming has a floor and no ceiling, open only", () => {
    const w = windowFor("upcoming", NOW);
    expect(w.to).toBeUndefined();
    expect(w.ascending).toBe(true);
    expect(w.statuses).toEqual(["open"]);
  });
  it("next7 and next30 are bounded", () => {
    expect(windowFor("next7", NOW).to).toBe("2027-01-17T12:00:00.000Z");
    expect(windowFor("next30", NOW).to).toBe("2027-02-09T12:00:00.000Z");
  });
  it("all spans upcoming and past, newest first", () => {
    const w = windowFor("all", NOW);
    expect(w.from).toBeUndefined();
    expect(w.to).toBeUndefined();
    expect(w.ascending).toBe(false);
    expect(w.statuses).toEqual(["open", "closed"]);
  });
  it("past is newest first and includes closed imports", () => {
    const w = windowFor("past", NOW);
    expect(w.from).toBeUndefined();
    expect(w.ascending).toBe(false);
    expect(w.statuses).toContain("closed");
    expect(w.statuses).not.toContain("draft");
  });
});

describe("text helpers", () => {
  it("strips filter metacharacters from search", () => {
    expect(safeSearchTerm("a,b)(c*%\"d")).toBe("a b c d");
  });
  it("plainText strips markup and truncates at a word", () => {
    expect(plainText("<p>Bring a <b>laptop</b>.</p>")).toBe("Bring a laptop .");
    const long = plainText("word ".repeat(200), 50);
    expect(long.length).toBeLessThanOrEqual(53);
    expect(long.endsWith("...")).toBe(true);
  });
  it("eventsQueryString drops defaults", () => {
    expect(eventsQueryString({ when: "upcoming", limit: 12 })).toBe("");
    expect(eventsQueryString({ when: "past", q: "x", limit: 24 })).toBe("?when=past&q=x&limit=24");
  });
});

describe("toPublicEvent", () => {
  it("returns exactly the public fields and no join link or ids", () => {
    const e = toPublicEvent(row(), 4, "catalyst", "https://learn.wearebcc.org/events/code-night/register");
    expect(Object.keys(e).sort()).toEqual(
      [
        "age_max", "age_min", "categories", "cover_image_url", "description", "ends_at", "format", "location",
        "organizer_name", "program", "register_url", "seats_left", "slug", "starts_at", "timezone", "title",
      ].sort(),
    );
    expect(e.seats_left).toBe(6);
    expect(e.register_url).toBe("https://learn.wearebcc.org/events/code-night/register");
    expect(e.program).toBe("catalyst");
    expect(e.description).toBe("Bring a laptop .");
    expect(JSON.stringify(e)).not.toMatch(/zoom|program_id|"id"/);
  });
  it("seats_left is null without capacity and never negative", () => {
    expect(toPublicEvent(row({ capacity: null }), 3, "p", "https://x").seats_left).toBeNull();
    expect(toPublicEvent(row({ capacity: 2 }), 9, "p", "https://x").seats_left).toBe(0);
  });
});

describe("queryEvents builds the expected query", () => {
  function fake(rows: unknown[]) {
    const calls: [string, ...unknown[]][] = [];
    const q: Record<string, unknown> = {};
    for (const m of ["select", "in", "is", "eq", "gte", "lt", "contains", "or", "order", "range"]) {
      q[m] = (...a: unknown[]) => {
        calls.push([m, ...a]);
        return q;
      };
    }
    q.then = (res: (v: unknown) => unknown) => res({ data: rows });
    return { svc: { from: () => q } as never, calls };
  }
  it("applies program, window, filters and the lookahead range", async () => {
    const { svc, calls } = fake([]);
    await queryEvents(svc, "p1", parseEventsQuery({ when: "next7", q: "code", category: "Family", format: "virtual", limit: "5", offset: "10" }), NOW);
    const has = (...c: unknown[]) => calls.some((x) => JSON.stringify(x) === JSON.stringify(c));
    expect(has("eq", "program_id", "p1")).toBe(true);
    expect(has("is", "archived_at", null)).toBe(true);
    expect(has("eq", "format", "virtual")).toBe(true);
    expect(has("contains", "categories", ["Family"])).toBe(true);
    expect(has("or", "title.ilike.%code%,description.ilike.%code%")).toBe(true);
    expect(has("range", 10, 15)).toBe(true);
    expect(has("in", "status", ["open"])).toBe(true);
  });
  it("skips the program filter for the marketing apex", async () => {
    const { svc, calls } = fake([]);
    await queryEvents(svc, null, parseEventsQuery({}), NOW);
    expect(calls.some((c) => c[0] === "eq" && c[1] === "program_id")).toBe(false);
  });
});

describe("eventCardHref", () => {
  const base = { slug: "py", landingHref: "/bcc/py" };
  it("keeps a past BGC event inside the BGC events layout", () => {
    expect(eventCardHref({ ...base, past: true, bgcSkin: true })).toBe("/events/py/register");
  });
  it("still sends an upcoming BGC event to its landing page", () => {
    expect(eventCardHref({ ...base, past: false, bgcSkin: true })).toBe("/bcc/py");
  });
  it("leaves BCC unchanged, past or not", () => {
    expect(eventCardHref({ ...base, past: true, bgcSkin: false })).toBe("/bcc/py");
    expect(eventCardHref({ slug: "py", past: true, bgcSkin: false })).toBe("/events/py/register");
  });
});
