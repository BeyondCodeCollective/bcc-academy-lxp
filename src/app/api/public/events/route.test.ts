import { beforeEach, describe, expect, it, vi } from "vitest";

const st = vi.hoisted(() => ({
  program: { id: "p1", org: "bgc" } as { id: string; org: string } | null,
  events: [] as Record<string, unknown>[],
  seats: [] as { event_id: string }[],
  rl: { ok: true } as { ok: true } | { ok: false; retryAfter: number },
  host: "bccacademy.io",
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: st.host }) }));

vi.mock("@/lib/rate-limit", () => ({ rateLimit: () => st.rl, getClientIp: () => "1.1.1.1" }));
vi.mock("@/lib/link-origin", () => ({ getLinkOrigin: async () => "https://bccacademy.io" }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from(table: string) {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "in", "is", "eq", "gte", "lt", "contains", "or", "order", "range", "limit"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: st.program });
      q.then = (res: (v: unknown) => unknown) => res({ data: table === "events" ? st.events : st.seats });
      return q;
    },
  }),
}));

import { GET, OPTIONS } from "./route";

const get = (qs: string) => GET(new Request(`https://bccacademy.io/api/public/events${qs}`));

beforeEach(() => {
  st.program = { id: "p1", org: "bgc" };
  st.host = "bccacademy.io";
  st.rl = { ok: true };
  st.seats = [{ event_id: "e1" }, { event_id: "e1" }];
  st.events = [
    {
      id: "e1", program_id: "p1", slug: "code-night", title: "Code Night", description: "Hi", starts_at: "2027-01-15T23:00:00Z",
      ends_at: null, timezone: "America/New_York", location: null, join_url: "https://zoom.us/j/secret", capacity: 5,
      max_attendees_per_registration: 5, status: "open", waitlist_enabled: true, show_remaining_seats: true, hidden_questions: [],
      offer_window_hours: 24, cover_image_url: null, organizer_name: "BGC", format: "virtual", categories: ["Family"], age_min: null, age_max: null,
    },
  ];
});

describe("GET /api/public/events brand scope", () => {
  it("serves any program on the apex", async () => {
    expect((await get("?program=bgc")).status).toBe(200);
  });
  it("serves a program on its own brand host", async () => {
    st.host = "learn.wearebgc.org";
    expect((await get("?program=bgc")).status).toBe(200);
  });
  it("404s a program owned by the other brand", async () => {
    st.host = "learn.wearebcc.org";
    expect((await get("?program=bgc")).status).toBe(404);
    st.host = "learn.wearebgc.org";
    st.program = { id: "p2", org: "bcc" };
    expect((await get("?program=catalyst")).status).toBe(404);
  });
});

describe("GET /api/public/events", () => {
  it("requires a program and 404s an unknown one", async () => {
    expect((await get("")).status).toBe(400);
    st.program = null;
    expect((await get("?program=nope")).status).toBe(404);
  });

  it("returns the public shape with CORS and cache headers, and no PII or internals", async () => {
    const res = await get("?program=bgc");
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("cache-control")).toContain("s-maxage=60");
    const body = await res.json();
    expect(body.has_more).toBe(false);
    expect(body.events).toHaveLength(1);
    expect(body.events[0]).toMatchObject({ slug: "code-night", seats_left: 3, register_url: "https://bccacademy.io/events/code-night/register" });
    const text = JSON.stringify(body);
    for (const banned of ["zoom", "join_url", "program_id", "email", "attendee", "registration", "phone", "first_name"]) {
      expect(text).not.toContain(banned);
    }
  });

  it("rate limits", async () => {
    st.rl = { ok: false, retryAfter: 30 };
    const res = await get("?program=bgc");
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("30");
  });

  it("answers preflight", () => {
    expect(OPTIONS().status).toBe(204);
  });
});
