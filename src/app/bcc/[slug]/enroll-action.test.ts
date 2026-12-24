import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  existing: null as { id: string; last_confirmation_at: string | null } | null,
  claimed: [] as { id: string }[],
  account: [] as { id: string; email: string }[],
  updates: [] as Record<string, unknown>[],
  inserts: [] as Record<string, unknown>[],
  questions: [] as { id: string; label: string; options: string[] }[],
  enrollOnSignup: false,
  upserts: [] as Record<string, unknown>[],
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "bccacademy.io" }) }));
vi.mock("@/lib/rate-limit-action", () => ({ publicActionLimit: async () => null }));
vi.mock("@/lib/email", () => ({ sendEventConfirmationEmail: mocks.send }));
vi.mock("@/lib/enroll", () => ({
  enrollEmailInTrack: async () => ({ inviteToken: "tok", programSlug: "catalyst", isNew: false }),
}));
vi.mock("@/lib/programs/server", () => ({ getProgramWithOverrides: async () => ({ name: "Catalyst" }) }));
vi.mock("@/lib/landing-pages", () => ({
  getLandingPage: async () => ({
    nativeEnroll: true,
    comingSoon: false,
    enrollOnSignup: mocks.enrollOnSignup,
    trackSlug: "catalyst-labs",
    headline: "Catalyst Labs",
    signupQuestions: mocks.questions,
    sessions: [{ id: "2026-11-19", label: "Nov 19", startUtc: "2026-11-19T23:00:00Z", endUtc: null, timezone: "America/New_York" }],
  }),
}));

// Minimal chainable stand-in for the PostgREST builder: every filter returns the
// builder, and awaiting it (or maybeSingle) resolves what the test configured.
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from(table: string) {
      let op: "select" | "update" | "insert" = "select";
      const q: Record<string, unknown> = {};
      const chain = () => q;
      for (const m of ["eq", "is", "ilike", "or", "limit"]) q[m] = chain;
      q.select = () => q;
      q.update = (values: Record<string, unknown>) => {
        op = "update";
        mocks.updates.push(values);
        return q;
      };
      q.insert = (values: Record<string, unknown>) => {
        mocks.inserts.push(values);
        return { select: () => ({ maybeSingle: async () => ({ data: { id: "new-id" } }) }) };
      };
      q.upsert = async (values: Record<string, unknown>) => {
        mocks.upserts.push(values);
        return { error: null };
      };
      q.maybeSingle = async () => ({ data: mocks.existing });
      q.then = (resolve: (v: unknown) => void) => {
        if (table === "students") return resolve({ data: mocks.account });
        if (table === "programs") return resolve({ data: [{ id: "prog-1" }] });
        return resolve({ data: op === "update" ? mocks.claimed : [] });
      };
      return q;
    },
  }),
}));

import { enrollInCourse } from "./enroll-action";

const input = {
  slug: "catalyst-labs",
  firstName: "Gabrielle",
  lastName: "Newsam",
  email: "GDNewsam@msn.com",
  sessionId: "2026-11-19",
  origin: "https://bccacademy.io",
};

beforeEach(() => {
  mocks.send.mockReset().mockResolvedValue(undefined);
  mocks.existing = null;
  mocks.claimed = [];
  mocks.account = [];
  mocks.updates = [];
  mocks.inserts = [];
  mocks.questions = [];
  mocks.enrollOnSignup = false;
  mocks.upserts = [];
});

describe("enrollInCourse account match", () => {
  it.each(["j_hn@msn.com", "j%@msn.com", "j*@msn.com"])("never enrolls another account for %s", async (email) => {
    mocks.enrollOnSignup = true;
    mocks.account = [{ id: "s1", email: "john@msn.com" }];
    await enrollInCourse({ ...input, email });
    expect(mocks.upserts).toHaveLength(0);
    expect(mocks.send.mock.calls[0][0]).toMatchObject({ returning: false });
  });
});

describe("enrollInCourse confirmation email", () => {
  it("confirms a new signup and stamps last_confirmation_at", async () => {
    expect(await enrollInCourse(input)).toEqual({ ok: true, enrolled: true, signupId: "new-id" });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send.mock.calls[0][0]).toMatchObject({ to: "gdnewsam@msn.com", returning: false });
    expect(mocks.inserts[0].last_confirmation_at).toEqual(expect.any(String));
  });

  it("uses returning-user wording when the email already has an account", async () => {
    mocks.account = [{ id: "s1", email: "gdnewsam@msn.com" }];
    await enrollInCourse(input);
    expect(mocks.send.mock.calls[0][0]).toMatchObject({ returning: true });
  });

  it("re-sends on a repeat submit once the throttle window has passed", async () => {
    mocks.existing = { id: "r1", last_confirmation_at: "2026-10-16T19:16:25Z" };
    mocks.claimed = [{ id: "r1" }];
    mocks.account = [{ id: "s1", email: "gdnewsam@msn.com" }];
    expect(await enrollInCourse(input)).toEqual({ ok: true, enrolled: true, signupId: "r1" });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send.mock.calls[0][0]).toMatchObject({ returning: true });
    expect(mocks.inserts).toHaveLength(0);
  });

  it("does not re-send inside the 10 minute window", async () => {
    mocks.existing = { id: "r1", last_confirmation_at: new Date().toISOString() };
    mocks.claimed = [];
    expect(await enrollInCourse(input)).toEqual({ ok: true, enrolled: true, signupId: "r1" });
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.inserts).toHaveLength(0);
  });

  it("releases the claim and reports failure when a repeat send fails", async () => {
    mocks.existing = { id: "r1", last_confirmation_at: "2026-10-16T19:16:25Z" };
    mocks.claimed = [{ id: "r1" }];
    mocks.send.mockRejectedValue(new Error("resend down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await enrollInCourse(input);
    expect(res.ok).toBe(false);
    expect(mocks.updates.at(-1)).toEqual({ last_confirmation_at: "2026-10-16T19:16:25Z" });
  });
});

describe("email-only registration (no name)", () => {
  it("saves the seat and sends the confirmation without a first or last name", async () => {
    const res = await enrollInCourse({ slug: "catalyst-labs", email: "Ana@Example.com", sessionId: "2026-11-19" });
    expect(res).toEqual({ ok: true, enrolled: true, signupId: "new-id" });
    expect(mocks.inserts[0]).toMatchObject({ email: "ana@example.com", name: null, first_name: null, last_name: null, zip_code: null, heard_about: null });
    expect(mocks.send.mock.calls[0][0]).toMatchObject({ to: "ana@example.com", firstName: "" });
  });

  it("keeps a name when Google supplies one", async () => {
    await enrollInCourse({ slug: "catalyst-labs", email: "ana@example.com", firstName: "Ana", lastName: "Reyes", sessionId: "2026-11-19" });
    expect(mocks.inserts[0]).toMatchObject({ name: "Ana Reyes", first_name: "Ana", last_name: "Reyes" });
  });
});

describe("signup questions", () => {
  const resident = { id: "resident", label: "Are you a City of South Fulton resident?", options: ["Yes", "No", "Unsure"] };

  it("rejects a signup that skips a required question", async () => {
    mocks.questions = [resident];
    const res = await enrollInCourse(input);
    expect(res).toEqual({ ok: false, error: `Please answer: ${resident.label}` });
    expect(mocks.inserts).toHaveLength(0);
  });

  it("rejects an answer that is not one of the choices", async () => {
    mocks.questions = [resident];
    const res = await enrollInCourse({ ...input, answers: { resident: "Maybe" } });
    expect(res.ok).toBe(false);
    expect(mocks.inserts).toHaveLength(0);
  });

  it("stores each answer under its question text", async () => {
    mocks.questions = [resident];
    const res = await enrollInCourse({ ...input, answers: { resident: "Yes" } });
    expect(res.ok).toBe(true);
    expect(mocks.inserts[0]?.answers).toEqual({ [resident.label]: "Yes" });
  });
  it("requires text when an answer is Other and stores it", async () => {
    const employment = { id: "employment", label: "Employed?", options: ["Employed", "Other"] };
    mocks.questions = [employment];
    const bare = await enrollInCourse({ ...input, answers: { employment: "Other" } });
    expect(bare).toEqual({ ok: false, error: `Please tell us more: ${employment.label}` });
    const res = await enrollInCourse({ ...input, answers: { employment: "Other" }, otherDetails: { employment: " Student " } });
    expect(res.ok).toBe(true);
    expect(mocks.inserts[0]?.answers).toEqual({ [employment.label]: "Other: Student" });
  });

  it("stores the age range and rejects an unknown one", async () => {
    mocks.questions = [];
    expect((await enrollInCourse({ ...input, ageRange: "12-17" })).ok).toBe(false);
    const res = await enrollInCourse({ ...input, ageRange: "25-34" });
    expect(res.ok).toBe(true);
    expect(mocks.inserts[0]?.answers).toEqual({ "Age range": "25-34" });
  });
});

describe("enrollInCourse enroll on signup", () => {
  it("enrolls an existing account right away when the page opts in", async () => {
    mocks.enrollOnSignup = true;
    mocks.account = [{ id: "s1", email: "gdnewsam@msn.com" }];
    await enrollInCourse(input);
    expect(mocks.upserts).toEqual([{ student_id: "s1", track_slug: "catalyst-labs", program_id: "prog-1" }]);
  });

  it("does nothing for a new email, which is enrolled when the link is opened", async () => {
    mocks.enrollOnSignup = true;
    mocks.account = [];
    await enrollInCourse(input);
    expect(mocks.upserts).toHaveLength(0);
  });

  it("does nothing when the page has not opted in", async () => {
    mocks.account = [{ id: "s1", email: "gdnewsam@msn.com" }];
    await enrollInCourse(input);
    expect(mocks.upserts).toHaveLength(0);
  });
});
