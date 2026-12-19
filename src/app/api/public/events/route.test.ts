import { beforeEach, describe, expect, it, vi } from "vitest";

const st = vi.hoisted(() => ({
  program: { id: "p1", slug: "bgc", org: "bgc" } as { id: string; slug: string; org: string } | null,
  brandPrograms: [{ id: "p1", slug: "bgc", org: "bgc" }] as { id: string; slug: string; org: string }[],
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
      q.then = (res: (v: unknown) => unknown) =>
        res({ data: table === "events" ? st.events : table === "programs" ? st.brandPrograms : st.seats });
      return q;
    },
  }),
}));

import { GET, OPTIONS } from "./route";

const get = (qs: string, origin?: string) =>
  GET(new Request(`https://bccacademy.io/api/public/events${qs}`, { headers: origin ? { origin } : {} }));

beforeEach(() => {
  st.program = { id: "p1", slug: "bgc", org: "bgc" };
  st.brandPrograms = [{ id: "p1", slug: "bgc", org: "bgc" }];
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
    st.program = { id: "p2", slug: "catalyst", org: "bcc" };
    expect((await get("?program=catalyst")).status).toBe(404);
  });
});

describe("GET /api/public/events", () => {
  it("requires brand or program on the apex and 404s an unknown program", async () => {
    expect((await get("")).status).toBe(400);
    st.program = null;
    expect((await get("?program=nope")).status).toBe(404);
  });

  it("returns cta fields and date_only for each item", async () => {
    st.events = [
      { ...st.events[0], id: "e2", slug: "fr-jan", cta_label: "Apply", cta_url: "https://example.org/apply", starts_at: "2027-01-01T05:00:00Z", ends_at: "2027-02-01T05:00:00Z" },
      { ...st.events[0], id: "e3", slug: "lab", cta_label: "Join the waitlist", cta_url: null },
      { ...st.events[0], id: "e4", slug: "plain", cta_label: null, cta_url: null },
    ];
    const body = await (await get("?program=bgc")).json();
    expect(body.events[0]).toMatchObject({ cta_label: "Apply", cta_url: "https://example.org/apply", date_only: true });
    expect(body.events[1]).toMatchObject({ cta_label: "Join the waitlist", cta_url: null, date_only: false });
    expect(body.events[2]).toMatchObject({ cta_label: null, cta_url: null });
  });

  it("returns the public shape with CORS and cache headers, and no PII or internals", async () => {
    const res = await get("?program=bgc");
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=60, stale-while-revalidate=300");
    const body = await res.json();
    expect(body.has_more).toBe(false);
    expect(body.events).toHaveLength(1);
    expect(body.events[0]).toMatchObject({ slug: "code-night", seats_left: 3, program: "bgc", register_url: "https://bccacademy.io/events/code-night/register" });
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
    const res = OPTIONS(new Request("https://bccacademy.io/api/public/events", { method: "OPTIONS", headers: { origin: "https://www.wearebgc.org" } }));
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("https://www.wearebgc.org");
  });
});

describe("GET /api/public/events brand param", () => {
  it("serves a brand on the apex with absolute learn-host register urls", async () => {
    const res = await get("?brand=bgc");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events[0]).toMatchObject({ program: "bgc", register_url: "https://bccacademy.io/events/code-night/register" });
  });
  it("uses the bcc host for a bcc program", async () => {
    st.brandPrograms = [{ id: "p1", slug: "catalyst", org: "bcc" }];
    const body = await (await get("?brand=bcc")).json();
    expect(body.events[0].register_url).toBe("https://learn.wearebcc.org/events/code-night/register");
  });
  it("rejects an unknown brand", async () => {
    expect((await get("?brand=nope")).status).toBe(400);
  });
  it("brand host implies the brand with no params", async () => {
    st.host = "learn.wearebgc.org";
    expect((await get("")).status).toBe(200);
  });
  it("404s a brand param that disagrees with the host", async () => {
    st.host = "learn.wearebgc.org";
    expect((await get("?brand=bcc")).status).toBe(404);
  });
  it("404s a program outside the requested brand", async () => {
    st.program = { id: "p2", slug: "catalyst", org: "bcc" };
    expect((await get("?brand=bgc&program=catalyst")).status).toBe(404);
  });
  it("an empty brand returns no events", async () => {
    st.brandPrograms = [];
    st.events = [];
    const body = await (await get("?brand=bcc")).json();
    expect(body.events).toEqual([]);
  });
});

describe("GET /api/public/events CORS", () => {
  it("echoes an allowed origin and varies on Origin", async () => {
    const res = await get("?brand=bgc", "https://wearebgc.org");
    expect(res.headers.get("access-control-allow-origin")).toBe("https://wearebgc.org");
    expect(res.headers.get("vary")).toContain("Origin");
  });
  it("withholds it from other origins, including on errors", async () => {
    expect((await get("?brand=bgc", "https://evil.com")).headers.get("access-control-allow-origin")).toBeNull();
    const err = await get("", "https://www.wearebcc.org");
    expect(err.status).toBe(400);
    expect(err.headers.get("access-control-allow-origin")).toBe("https://www.wearebcc.org");
  });
});
