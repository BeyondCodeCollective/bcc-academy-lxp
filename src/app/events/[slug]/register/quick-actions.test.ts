import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const consent = vi.fn(async (..._a: unknown[]) => {});
  const state = {
    student: null as { id: string } | null,
    existingReg: null as unknown,
    rpc: { data: [{ outcome: "confirmed", first_name: "Ada", last_name: "Lovelace", ticket_code: "TCK1", cancel_token: "ctok" }] as unknown, error: null as unknown },
    event: { id: "ev1", program_id: "prog1", slug: "code-night", title: "Code Night", status: "open", starts_at: "2027-01-10T23:00:00Z", ends_at: null, timezone: "America/New_York", location: null, join_url: null, programName: "Beyond Code Centers", max_attendees_per_registration: 3 } as Record<string, unknown> | null,
    createUser: { data: { user: { id: "auth1" } }, error: null as unknown },
    sessionEmail: null as string | null,
    tbc: false,
    rate: [] as { scope: string; ok: boolean }[],
  };
  const calls = { inserts: [] as { table: string; row: unknown }[], upserts: [] as { table: string; row: unknown }[], deletes: [] as string[], rpcArgs: [] as Record<string, unknown>[] };
  const afterFns: (() => Promise<void> | void)[] = [];
  return {
    consent,
    state,
    calls,
    afterFns,
    regEmail: vi.fn(async (..._a: unknown[]) => {}),
    waitEmail: vi.fn(async (..._a: unknown[]) => {}),
    generateLink: vi.fn(async (..._a: unknown[]) => ({ data: { properties: { hashed_token: "hash1", email_otp: "12345678" } }, error: null })),
    createUser: vi.fn(async (..._a: unknown[]) => state.createUser),
    rateLimit: vi.fn(({ scope }: { scope: string }) => ({ ok: !state.rate.some((r) => r.scope === scope && !r.ok) })),
  };
});

vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7", host: "learn.wearebcc.org" }) }));
vi.mock("next/server", () => ({ after: (fn: () => Promise<void> | void) => void m.afterFns.push(fn) }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: m.rateLimit }));
vi.mock("@/lib/email", () => ({ sendEventRegistrationEmail: m.regEmail, sendEventWaitlistEmail: m.waitEmail }));
vi.mock("@/lib/events-bridge", () => ({ linkEventHistory: async () => 0 }));
vi.mock("@/lib/link-origin", () => ({ getLinkOrigin: async () => "https://learn.wearebcc.org" }));
vi.mock("@/lib/events-server", () => ({
  currentProgramIdOrNull: async () => null,
  getEventBySlug: async () => m.state.event,
  dateTbcIds: async () => (m.state.tbc ? new Set(["ev1"]) : new Set()),
}));

function builder(table: string) {
  let op: "select" | "insert" | "delete" | "upsert" = "select";
  const b: Record<string, unknown> = {};
  const self = () => b;
  for (const k of ["select", "eq", "neq", "limit", "in"]) b[k] = self;
  b.insert = (row: unknown) => ((op = "insert"), m.calls.inserts.push({ table, row }), b);
  b.upsert = async (row: unknown) => (m.calls.upserts.push({ table, row }), { error: null });
  b.delete = () => ((op = "delete"), b);
  const result = () => {
    if (table === "students") return { data: m.state.student };
    if (table === "event_registrations") {
      if (op === "insert") return { data: { id: "reg1" }, error: null };
      return { data: m.state.existingReg };
    }
    return { data: null };
  };
  b.maybeSingle = async () => result();
  b.single = async () => result();
  b.then = (res: (v: unknown) => unknown) => {
    if (op === "delete") m.calls.deletes.push(table);
    return Promise.resolve({ data: null, error: null }).then(res);
  };
  return b;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: m.state.sessionEmail ? { email: m.state.sessionEmail } : null } }) } }),
  createServiceClient: () => ({
    from: builder,
    rpc: async (_n: string, args: Record<string, unknown>) => (m.calls.rpcArgs.push(args), m.state.rpc),
    auth: { admin: { createUser: m.createUser, generateLink: m.generateLink } },
  }),
}));

vi.mock("@/lib/marketing-consent", () => ({ captureMarketingConsent: m.consent }));

import { quickRegisterForEvent } from "./quick-actions";

const input = { eventSlug: "code-night", firstName: "Ada", lastName: "Lovelace", email: "  Ada@Example.TEST ", registrant: { date_of_birth: "1990-12-10" } };
const flushAfter = async () => {
  for (const fn of m.afterFns.splice(0)) await fn();
};

beforeEach(() => {
  vi.clearAllMocks();
  m.afterFns.length = 0;
  m.calls.inserts.length = 0;
  m.calls.upserts.length = 0;
  m.calls.deletes.length = 0;
  m.calls.rpcArgs.length = 0;
  m.state.student = null;
  m.state.existingReg = null;
  m.state.sessionEmail = null;
  m.state.tbc = false;
  m.state.rate = [];
  m.state.createUser = { data: { user: { id: "auth1" } }, error: null };
  m.state.rpc = { data: [{ outcome: "confirmed", first_name: "Ada", last_name: "Lovelace", ticket_code: "TCK1", cancel_token: "ctok" }], error: null };
  m.state.event = { id: "ev1", program_id: "prog1", slug: "code-night", title: "Code Night", status: "open", starts_at: "2027-01-10T23:00:00Z", ends_at: null, timezone: "America/New_York", location: null, join_url: null, programName: "Beyond Code Centers", max_attendees_per_registration: 3 };
});

describe("quickRegisterForEvent marketing consent", () => {
  it("passes the ticked box with the registrant's own date of birth, never a separate one", async () => {
    await quickRegisterForEvent({ ...input, marketing: { consent: true, guardian: false, dateOfBirth: "2000-01-01" } as never });
    await flushAfter();
    expect(m.consent).toHaveBeenCalledWith(expect.objectContaining({ marketing: expect.objectContaining({ consent: true, dateOfBirth: "1990-12-10", source: "event_registration" }) }));
    expect(m.consent.mock.calls[0][0]).not.toHaveProperty("assumeAdult");
  });

  it("no checkbox ticked: nothing to record", async () => {
    await quickRegisterForEvent(input);
    await flushAfter();
    expect(m.consent).toHaveBeenCalledWith(expect.objectContaining({ marketing: null }));
  });
});

describe("quickRegisterForEvent", () => {
  it("new account: creates the learner, registers under the event's program, emails confirmation with sign-in", async () => {
    const r = await quickRegisterForEvent(input);
    expect(r).toEqual({ ok: true, waitlisted: false, email: "ada@example.test", alreadySignedIn: false, attendees: ["Ada Lovelace"], next: "/events/code-night", detailsTokens: ["ctok"] });
    expect(m.createUser).toHaveBeenCalledWith({ email: "ada@example.test", email_confirm: true });
    expect(m.calls.upserts[0]).toMatchObject({ table: "students", row: { id: "auth1", email: "ada@example.test", role: "student", program_id: "prog1" } });
    expect(m.calls.inserts[0]).toMatchObject({ table: "event_registrations", row: { event_id: "ev1", program_id: "prog1", parent_email: "ada@example.test", student_id: "auth1" } });
    await flushAfter();
    const mail = m.regEmail.mock.calls[0][0] as { to: string; signIn: { url: string; code: string } };
    expect(mail.to).toBe("ada@example.test");
    expect(mail.signIn.code).toBe("12345678");
    expect(mail.signIn.url).toContain("https://learn.wearebcc.org/auth/confirm?");
    expect(mail.signIn.url).toContain("token_hash=hash1");
    // The button lands on the event page on the BCC host, never the generic dashboard.
    expect(mail.signIn.url).toContain("next=%2Fevents%2Fcode-night");
    expect(mail.signIn.url).not.toMatch(/bccacademy\.io|wearebgc/);
    expect(m.generateLink).toHaveBeenCalledWith(expect.objectContaining({ options: { redirectTo: expect.stringContaining("next=%2Fevents%2Fcode-night") } }));
  });

  it("existing account: reuses it, creates no auth user, issues no session", async () => {
    m.state.student = { id: "stu9" };
    const r = await quickRegisterForEvent(input);
    expect(r).toMatchObject({ ok: true, alreadySignedIn: false });
    expect(m.createUser).not.toHaveBeenCalled();
    expect(m.calls.upserts).toHaveLength(0);
    expect(m.calls.inserts[0]).toMatchObject({ row: { student_id: "stu9" } });
  });

  it("returns the same shape for new and existing accounts (no enumeration)", async () => {
    const fresh = await quickRegisterForEvent(input);
    m.state.student = { id: "stu9" };
    const existing = await quickRegisterForEvent({ ...input, email: "other@example.test" });
    expect(Object.keys(fresh).sort()).toEqual(Object.keys(existing).sort());
  });

  it("only skips the email proof for a browser already signed in as the same address", async () => {
    m.state.sessionEmail = "someone-else@example.test";
    expect(await quickRegisterForEvent(input)).toMatchObject({ alreadySignedIn: false });
    m.state.sessionEmail = "ada@example.test";
    expect(await quickRegisterForEvent(input)).toMatchObject({ alreadySignedIn: true });
  });

  it("rejects bad email and missing names without touching the database", async () => {
    for (const email of ["", "nope", "a@b", "a b@c.de"]) {
      expect(await quickRegisterForEvent({ ...input, email })).toEqual({ ok: false, error: "Enter a valid email address." });
    }
    expect(await quickRegisterForEvent({ ...input, lastName: "  " })).toMatchObject({ ok: false });
    expect(m.calls.inserts).toHaveLength(0);
    expect(m.createUser).not.toHaveBeenCalled();
  });

  it("duplicate registration: no second row or seat, same success answer, original ticket re-sent", async () => {
    m.state.existingReg = { id: "reg0", event_attendees: [{ first_name: "Ada", last_name: "Lovelace", ticket_code: "OLD1", cancel_token: "oldtok", status: "confirmed" }] };
    const r = await quickRegisterForEvent(input);
    expect(r).toMatchObject({ ok: true, waitlisted: false });
    // Look-alike tokens: a stranger typing this address must not be able to edit the real answers.
    expect((r as { detailsTokens: string[] }).detailsTokens).toHaveLength(1);
    expect((r as { detailsTokens: string[] }).detailsTokens).not.toContain("oldtok");
    expect(m.calls.inserts).toHaveLength(0);
    expect(m.createUser).not.toHaveBeenCalled();
    await flushAfter();
    expect((m.regEmail.mock.calls[0][0] as { attendees: { ticketCode: string }[] }).attendees[0].ticketCode).toBe("OLD1");
  });

  it("rate limits per network and per address before any write", async () => {
    m.state.rate = [{ scope: "event-quick-register", ok: false }];
    expect(await quickRegisterForEvent(input)).toMatchObject({ ok: false });
    m.state.rate = [{ scope: "event-quick-register-email", ok: false }];
    expect(await quickRegisterForEvent(input)).toMatchObject({ ok: false });
    expect(m.calls.inserts).toHaveLength(0);
    expect(m.createUser).not.toHaveBeenCalled();
  });

  it("honeypot: pretends success, writes and sends nothing", async () => {
    expect(await quickRegisterForEvent({ ...input, website: "http://spam.test" })).toMatchObject({ ok: true });
    expect(m.calls.inserts).toHaveLength(0);
    expect(m.createUser).not.toHaveBeenCalled();
    await flushAfter();
    expect(m.regEmail).not.toHaveBeenCalled();
  });

  it("full event: rolls the registration back and reports it", async () => {
    m.state.rpc = { data: [{ outcome: "full", seats_open: 0 }], error: null };
    expect(await quickRegisterForEvent(input)).toEqual({ ok: false, error: "This event is full." });
    expect(m.calls.deletes).toContain("event_registrations");
  });

  it("waitlisted: sends the waitlist email with sign-in, dated TBA when the event has no date", async () => {
    m.state.tbc = true;
    m.state.rpc = { data: [{ outcome: "waitlisted", first_name: "Ada", last_name: "Lovelace", ticket_code: "W1", cancel_token: "wt" }], error: null };
    expect(await quickRegisterForEvent(input)).toMatchObject({ ok: true, waitlisted: true });
    await flushAfter();
    expect(m.waitEmail.mock.calls[0][0]).toMatchObject({ dateTbc: true, signIn: { code: "12345678" } });
    expect(m.regEmail).not.toHaveBeenCalled();
  });

  it("closed or unknown event is refused", async () => {
    m.state.event = { ...(m.state.event as object), status: "closed" };
    expect(await quickRegisterForEvent(input)).toEqual({ ok: false, error: "Registration for this event is closed." });
    m.state.event = null;
    expect(await quickRegisterForEvent(input)).toEqual({ ok: false, error: "This event could not be found." });
  });

  it("does not create staff or admin accounts itself (the sign-in callback assigns their role)", async () => {
    const r = await quickRegisterForEvent({ ...input, email: "someone@wearebgc.org" });
    expect(r).toMatchObject({ ok: true });
    expect(m.createUser).not.toHaveBeenCalled();
    expect(m.calls.inserts[0]).toMatchObject({ row: { parent_email: "someone@wearebgc.org" } });
    expect((m.calls.inserts[0].row as Record<string, unknown>).student_id).toBeUndefined();
  });

  it("date of birth is always required", async () => {
    expect(await quickRegisterForEvent({ ...input, registrant: {} })).toEqual({ ok: false, error: "Attendee 1: enter a date of birth." });
    expect(m.calls.inserts).toHaveLength(0);
  });

  it("step one saves names and dates of birth only, and sends guests as extra attendees", async () => {
    const r = await quickRegisterForEvent({
      ...input,
      guests: [{ first_name: "Grace", last_name: "Hopper", date_of_birth: "2010-05-01" }],
    });
    expect(r).toMatchObject({ ok: true });
    const row = m.calls.inserts[0].row as Record<string, unknown>;
    expect(row).not.toHaveProperty("parent_phone");
    expect(row).not.toHaveProperty("zip");
    const placed = m.calls.rpcArgs[0].p_attendees as Record<string, string>[];
    expect(placed).toHaveLength(2);
    expect(placed[0]).toMatchObject({ first_name: "Ada", date_of_birth: "1990-12-10" });
    expect(placed[1]).toMatchObject({ first_name: "Grace", last_name: "Hopper" });
  });

  it("returns one secret per person so step two can update this same registration", async () => {
    m.state.rpc = {
      data: [
        { outcome: "confirmed", first_name: "Ada", last_name: "Lovelace", ticket_code: "T1", cancel_token: "tok-ada" },
        { outcome: "confirmed", first_name: "Grace", last_name: "Hopper", ticket_code: "T2", cancel_token: "tok-grace" },
      ],
      error: null,
    };
    const r = await quickRegisterForEvent({ ...input, guests: [{ first_name: "Grace", last_name: "Hopper", date_of_birth: "2010-05-01" }] });
    expect(r).toMatchObject({ ok: true, detailsTokens: ["tok-ada", "tok-grace"] });
    expect(m.calls.inserts.filter((i) => i.table === "event_registrations")).toHaveLength(1);
  });

  it("refuses more attendees than the event allows, before any write", async () => {
    const guest = { first_name: "G", last_name: "H", date_of_birth: "2010-05-01" };
    const r = await quickRegisterForEvent({ ...input, guests: [guest, guest, guest] });
    expect(r).toEqual({ ok: false, error: "You can register up to 3 attendees at a time." });
    expect(m.calls.inserts).toHaveLength(0);
  });

  it("a guest without a date of birth, or with an option not on the list, is refused", async () => {
    expect(await quickRegisterForEvent({ ...input, guests: [{ first_name: "G", last_name: "H" }] })).toMatchObject({ ok: false, error: expect.stringContaining("Attendee 2") });
    expect(await quickRegisterForEvent({ ...input, registrant: { date_of_birth: "1990-12-10", grade: "99" } })).toMatchObject({ ok: false });
  });

  it("a party that does not fit reports how many spots are open", async () => {
    m.state.rpc = { data: [{ outcome: "full", seats_open: 1 }], error: null };
    expect(await quickRegisterForEvent(input)).toEqual({ ok: false, error: "Only 1 spot left." });
  });
});
