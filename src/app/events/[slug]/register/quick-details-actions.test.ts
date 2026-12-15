import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const state = {
    event: { id: "ev1", slug: "code-night", hidden_questions: [] as string[] } as Record<string, unknown> | null,
    found: [] as { id: string; registration_id: string; cancel_token: string }[],
    rateOk: true,
  };
  const calls = { updates: [] as { table: string; patch: Record<string, unknown>; id: string }[], inserts: 0 };
  return { state, calls };
});

vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }) }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: () => ({ ok: m.state.rateOk }) }));
vi.mock("@/lib/events-server", () => ({
  currentProgramIdOrNull: async () => null,
  getEventBySlug: async () => m.state.event,
}));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (_c: string, v: string) => (b._id = v, b);
      b.in = () => b;
      b.neq = () => b;
      b.returns = async () => ({ data: m.state.found });
      b.insert = () => (m.calls.inserts++, b);
      b.update = (patch: Record<string, unknown>) => ({
        eq: async (_c: string, id: string) => (m.calls.updates.push({ table, patch, id }), { error: null }),
      });
      return b;
    },
  }),
}));

import { saveRegistrationDetails } from "./quick-details-actions";

const T1 = "11111111-1111-4111-8111-111111111111";
const T2 = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  m.calls.updates.length = 0;
  m.calls.inserts = 0;
  m.state.rateOk = true;
  m.state.event = { id: "ev1", slug: "code-night", hidden_questions: [] };
  m.state.found = [
    { id: "a1", registration_id: "reg1", cancel_token: T1 },
    { id: "a2", registration_id: "reg1", cancel_token: T2 },
  ];
});

describe("saveRegistrationDetails (step two)", () => {
  it("updates the same registration and each person, never inserting a second registration", async () => {
    const r = await saveRegistrationDetails({
      eventSlug: "code-night",
      registration: { phone: "313-555-0100", zip: "48201" },
      people: [
        { token: T1, answers: { grade: "11", allergies: "Peanuts" } },
        { token: T2, answers: { tshirt_size: "Youth M" } },
      ],
    });
    expect(r).toEqual({ ok: true });
    expect(m.calls.inserts).toBe(0);
    expect(m.calls.updates).toContainEqual({ table: "event_registrations", id: "reg1", patch: { parent_phone: "313-555-0100", zip: "48201" } });
    expect(m.calls.updates).toContainEqual({ table: "event_attendees", id: "a1", patch: { grade: "11", allergies: "Peanuts" } });
    expect(m.calls.updates).toContainEqual({ table: "event_attendees", id: "a2", patch: { tshirt_size: "Youth M" } });
  });

  it("skipping writes nothing: blank answers leave the registration untouched", async () => {
    const r = await saveRegistrationDetails({ eventSlug: "code-night", people: [{ token: T1, answers: { grade: "  " } }] });
    expect(r).toEqual({ ok: true });
    expect(m.calls.updates).toHaveLength(0);
  });

  it("drops answers to questions the admin switched off", async () => {
    m.state.event = { id: "ev1", slug: "code-night", hidden_questions: ["grade", "phone"] };
    await saveRegistrationDetails({
      eventSlug: "code-night",
      registration: { phone: "313-555-0100", cityState: "Detroit, MI" },
      people: [{ token: T1, answers: { grade: "11", allergies: "None" } }],
    });
    expect(m.calls.updates).toContainEqual({ table: "event_registrations", id: "reg1", patch: { city_state: "Detroit, MI" } });
    expect(m.calls.updates).toContainEqual({ table: "event_attendees", id: "a1", patch: { allergies: "None" } });
  });

  it("a token that matches nothing is a silent no-op, so registrations cannot be probed", async () => {
    m.state.found = [];
    const r = await saveRegistrationDetails({ eventSlug: "code-night", people: [{ token: T1, answers: { grade: "11" } }] });
    expect(r).toEqual({ ok: true });
    expect(m.calls.updates).toHaveLength(0);
  });

  it("refuses tokens from two different registrations, malformed tokens and bad options", async () => {
    m.state.found = [
      { id: "a1", registration_id: "reg1", cancel_token: T1 },
      { id: "a2", registration_id: "reg2", cancel_token: T2 },
    ];
    expect(await saveRegistrationDetails({ eventSlug: "code-night", people: [{ token: T1, answers: {} }, { token: T2, answers: {} }] })).toMatchObject({ ok: false });
    expect(await saveRegistrationDetails({ eventSlug: "code-night", people: [{ token: "nope", answers: {} }] })).toMatchObject({ ok: false });
    expect(await saveRegistrationDetails({ eventSlug: "code-night", people: [{ token: T1, answers: { grade: "99" } }] })).toEqual({ ok: false, error: "Pick an option from the list." });
    expect(m.calls.updates).toHaveLength(0);
  });

  it("rate limits", async () => {
    m.state.rateOk = false;
    expect(await saveRegistrationDetails({ eventSlug: "code-night", people: [{ token: T1, answers: {} }] })).toMatchObject({ ok: false });
  });
});
