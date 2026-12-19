import { beforeEach, describe, expect, it, vi } from "vitest";

const JOIN = "https://zoom.us/j/999888777?pwd=secret";
const st = vi.hoisted(() => ({
  event: {} as Record<string, unknown>,
  taken: 0,
  email: null as string | null,
  reg: null as unknown,
}));

vi.mock("@/components/bcc/app-header", () => ({ BccAppHeader: () => null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("notFound"); }, usePathname: () => "/events/code-night" }));
vi.mock("@/lib/programs/brand", () => ({ brandForHeaders: () => "bcc", eventsSkinForBrand: () => "bcc" }));
vi.mock("@/lib/events-host-redirect", () => ({ redirectEventToItsHost: async () => {} }));
vi.mock("@/lib/programs/server", () => ({ getProgram: async () => ({ slug: "catalyst" }) }));
vi.mock("@/lib/events-waitlist", () => ({ seatsTaken: async () => st.taken }));
vi.mock("@/lib/events-overlay", () => ({ overlayEventBySlug: () => null }));
vi.mock("@/lib/events-server", () => ({
  currentProgramIdOrNull: async () => null,
  getEventBySlug: async () => st.event,
  dateTbcIds: async () => new Set(),
  DATE_TBC_LABEL: "Date to be announced",
  landingHrefForEvent: async () => null,
}));
vi.mock("@/lib/library/access", () => ({ canSeeLibrary: async () => false }));
vi.mock("@/components/events/bcc-font", () => ({ bccFontClass: "" }));
vi.mock("@/components/events/share-button", () => ({ ShareButton: () => null }));
vi.mock("./quick-actions", () => ({ quickRegisterForEvent: vi.fn() }));
vi.mock("@/app/login/actions", () => ({ verifyLoginCode: vi.fn() }));
vi.mock("./actions", () => ({ registerForEvent: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: st.email ? { sub: "u1", email: st.email } : null } }) } }),
  createServiceClient: () => {
    const b: Record<string, unknown> = {};
    for (const k of ["select", "eq", "neq", "limit"]) b[k] = () => b;
    b.maybeSingle = async () => ({ data: st.reg });
    return { from: () => b };
  },
}));

import { renderToStaticMarkup } from "react-dom/server";
import EventRegisterPage from "./page";

const future = new Date(Date.now() + 7 * 864e5).toISOString();
const baseEvent = {
  id: "e1", program_id: "p1", slug: "code-night", title: "Code Night", description: "Bring a laptop.", status: "open",
  starts_at: future, ends_at: null, timezone: "America/New_York", location: "12 Main St, Detroit", join_url: JOIN,
  capacity: null, max_attendees_per_registration: 3, waitlist_enabled: false, show_remaining_seats: true, hidden_questions: [],
  cover_image_url: null, organizer_name: "Beyond Code Centers", format: "hybrid", categories: ["Coding"], age_min: 13, age_max: 18,
  programName: "Beyond Code Centers", programOrg: "bcc",
};

async function html() {
  const el = await EventRegisterPage({ params: Promise.resolve({ slug: "code-night" }) });
  return renderToStaticMarkup(el as never);
}

beforeEach(() => {
  st.event = { ...baseEvent };
  st.taken = 0;
  st.email = null;
  st.reg = null;
});

describe("BCC event page", () => {
  it("never puts the join link in the public HTML, whatever the format", async () => {
    for (const format of ["virtual", "hybrid", "in_person"]) {
      st.event = { ...baseEvent, format, location: format === "virtual" ? null : "12 Main St, Detroit" };
      const out = await html();
      expect(out).not.toContain("zoom.us");
      expect(out).not.toContain("secret");
    }
  });

  it("shows every public field an admin sets", async () => {
    const out = await html();
    expect(out).toContain("Code Night");
    expect(out).toContain("Bring a laptop.");
    expect(out).toContain("12 Main St, Detroit");
    expect(out).toContain("Also online");
    expect(out).toContain("Hybrid");
    expect(out).toContain("Beyond Code Centers");
    expect(out).toContain("Coding");
    expect(out).toContain("Up to 3 people per registration.");
    expect(out).toContain("Date of birth");
    expect(out).toContain("Add a guest (1 of 3)");
  });

  it("virtual event with no address says Online", async () => {
    st.event = { ...baseEvent, format: "virtual", location: null };
    const out = await html();
    expect(out).toContain("Online");
    expect(out).not.toContain("Also online");
  });

  it("respects show_remaining_seats", async () => {
    st.event = { ...baseEvent, capacity: 10 };
    st.taken = 7;
    expect(await html()).toContain("3 spots left");
    st.event = { ...baseEvent, capacity: 10, show_remaining_seats: false };
    expect(await html()).not.toMatch(/spots? left/);
  });

  it("full with a waitlist offers the waitlist; full without one says full and has no form", async () => {
    st.event = { ...baseEvent, capacity: 5, waitlist_enabled: true };
    st.taken = 5;
    const wait = await html();
    expect(wait).toContain("Join the waitlist");
    expect(wait).toContain('type="submit"');
    st.event = { ...baseEvent, capacity: 5, waitlist_enabled: false };
    const full = await html();
    expect(full).toContain("This event is full.");
    expect(full).not.toContain('type="submit"');
  });

  it("closed is visible with a clear message and no form; draft is not public", async () => {
    st.event = { ...baseEvent, status: "closed" };
    const out = await html();
    expect(out).toContain("Code Night");
    expect(out).toContain("Registration for this event is closed.");
    expect(out).not.toContain('type="submit"');
    st.event = { ...baseEvent, status: "draft" };
    await expect(html()).rejects.toThrow("notFound");
  });

  it("a signed-in registrant sees the join link and no form; someone else's session does not", async () => {
    st.email = "ada@example.test";
    st.reg = { event_attendees: [{ first_name: "Ada", last_name: "Lovelace", status: "confirmed" }] };
    const mine = await html();
    expect(mine).toContain(JOIN.replace(/&/g, "&amp;"));
    expect(mine).toContain("You&#x27;re registered.");
    expect(mine).not.toContain('type="submit"');
    st.reg = null;
    const other = await html();
    expect(other).not.toContain("zoom.us");
    expect(other).toContain('type="submit"');
  });

  it("a waitlisted registrant never gets the link", async () => {
    st.email = "ada@example.test";
    st.reg = { event_attendees: [{ first_name: "Ada", last_name: "Lovelace", status: "waitlisted" }] };
    const out = await html();
    expect(out).toContain("on the waitlist");
    expect(out).not.toContain("zoom.us");
  });

  it("never mentions or links BGC", async () => {
    expect((await html()).replace(/class="[^"]*"/g, "")).not.toMatch(/Black Girls Code|BGC|wearebgc/i);
  });
});
