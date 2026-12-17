import { beforeEach, describe, expect, it, vi } from "vitest";

const brand = vi.hoisted(() => ({ value: "bcc" as string | null }));
const registerPage = vi.hoisted(() => vi.fn(async () => "REGISTER_VIEW"));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("notFound"); } }));
vi.mock("@/lib/programs/brand", () => ({ brandForHeaders: () => brand.value }));
vi.mock("@/lib/events-server", () => ({
  currentProgramIdOrNull: async () => null,
  getEventBySlug: async () => ({
    id: "e1", slug: "x", title: "Event", status: "open", starts_at: "2027-01-12T15:00:00Z", ends_at: null,
    timezone: "America/New_York", location: "Hall", join_url: null, description: null, programName: "Org",
  }),
}));
vi.mock("@/lib/events-host-redirect", () => ({ redirectEventToItsHost: async () => {} }));
vi.mock("./register/page", () => ({ default: registerPage }));

import EventDetailsPage from "./page";

describe("/events/<slug> on the BCC host", () => {
  beforeEach(() => { brand.value = "bcc"; registerPage.mockClear(); });

  it("renders the register page, so the real form is inline on the detail page", async () => {
    const params = Promise.resolve({ slug: "x" });
    expect(await EventDetailsPage({ params })).toBe("REGISTER_VIEW");
    expect(registerPage).toHaveBeenCalledWith({ params, searchParams: undefined });
  });

  it("other hosts keep the plain details page", async () => {
    brand.value = "bgc";
    const out = await EventDetailsPage({ params: Promise.resolve({ slug: "x" }) });
    expect(out).not.toBe("REGISTER_VIEW");
    expect(registerPage).not.toHaveBeenCalled();
  });
});
