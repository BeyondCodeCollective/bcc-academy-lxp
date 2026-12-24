import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

const stored = vi.hoisted(() => ({ proposals: [] as { kind: string; proposed: { ids?: string[]; emails?: string[] } }[] }));
vi.mock("./actions/run", () => ({
  mayRunKind: (actor: { role: string }) => actor.role === "admin",
  storeProposal: async (_svc: unknown, _id: string, p: { kind: string; proposed: { ids?: string[] } }) => {
    stored.proposals.push(p);
    return { id: "card1", kind: p.kind, title: "t", rows: [], rowCount: 1, needsSecondConfirm: false, irreversible: false, expiresAt: "" };
  },
}));
vi.mock("@/app/dashboard/admin/actions-shared", () => ({
  assertTrackInActorProgram: async () => undefined,
  assertStudentInActorProgram: async () => undefined,
}));

import { fakeSvc, type FakeTables } from "./fake-db";
import { actionTools } from "./tools-actions";
import type { AssistantContext, ScopedProgram } from "./shared";

const BCC: ScopedProgram = { id: "p-bcc", slug: "atg", name: "Beyond the Game" };
const person = (id: string, over: Record<string, unknown> = {}) => ({
  id, email: `${id}@x.org`, first_name: id, last_name: "L", program_id: "p-bcc", role: "student", is_test: false, is_staff: false, ...over,
});
const tables = (): FakeTables => ({
  students: [person("a"), person("b"), person("bgc", { program_id: "p-bgc" }), person("staff", { is_staff: true })],
  track_overrides: [{ track_slug: "code-along", program_id: "p-bcc", name: "Code Along" }],
  student_tracks: [{ student_id: "a", track_slug: "code-along", program_id: "p-bcc" }],
});

function ctxFor(role: string | null): AssistantContext {
  return {
    svc: fakeSvc(tables()), programs: [BCC], programIds: ["p-bcc"], courses: [{ slug: "code-along", name: "Code Along" }],
    table: null, link: null, toolsUsed: [], logAccess: vi.fn(),
    actor: role ? ({ userId: "u1", role, isMaster: false } as AssistantContext["actor"]) : undefined,
  } as AssistantContext;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (t: any, args: Record<string, unknown>) => t.execute(args, { toolCallId: "t", messages: [] });

beforeEach(() => { stored.proposals.length = 0; });

describe("action tools", () => {
  it("offers no changes without an actor", async () => {
    const ctx = ctxFor(null);
    const out = await run(actionTools(ctx).propose_enrollment, { course: "code along", op: "enroll", emails: ["b@x.org"] });
    expect(out.refused).toBeTruthy();
    expect(stored.proposals).toHaveLength(0);
  });

  it("only stores a proposal and shows a card; nothing is executed", async () => {
    const ctx = ctxFor("admin");
    const out = await run(actionTools(ctx).propose_enrollment, { course: "code along", op: "enroll", emails: ["b@x.org"] });
    expect(out.proposed).toBe(true);
    expect(stored.proposals[0]).toMatchObject({ kind: "bulk_enrollment", proposed: { ids: ["b"] } });
    expect(ctx.cards).toHaveLength(1);
  });

  it("never includes a learner from another program or a staff account", async () => {
    const ctx = ctxFor("admin");
    const out = await run(actionTools(ctx).propose_enrollment, { course: "code along", op: "enroll", emails: ["b@x.org", "bgc@x.org", "staff@x.org"] });
    expect(out.proposed).toBe(true);
    expect(stored.proposals[0].proposed.ids).toEqual(["b"]);
  });

  it("refuses when every named person is out of scope", async () => {
    const ctx = ctxFor("admin");
    const out = await run(actionTools(ctx).propose_enrollment, { course: "code along", op: "enroll", emails: ["bgc@x.org"] });
    expect(out.refused).toBeTruthy();
    expect(stored.proposals).toHaveLength(0);
  });

  it("refuses 'everyone except' when none of the kept emails are enrolled", async () => {
    const ctx = ctxFor("admin");
    const out = await run(actionTools(ctx).propose_enrollment, { course: "code along", op: "unenroll", exceptEmails: ["nobody@x.org"] });
    expect(out.refused).toMatch(/remove everyone/);
    expect(stored.proposals).toHaveLength(0);
  });

  it("will not email an address that is not a learner, invite or sign-up entry in scope", async () => {
    const ctx = ctxFor("admin");
    const out = await run(actionTools(ctx).propose_login_invite, { course: "code along", email: "stranger@elsewhere.com" });
    expect(out.refused).toMatch(/won't email/);
    const bgc = await run(actionTools(ctx).propose_login_invite, { course: "code along", email: "bgc@x.org" });
    expect(bgc.refused).toMatch(/won't email/);
    expect(stored.proposals).toHaveLength(0);
  });

  it("emails a learner in scope, or someone already on the invite or sign-up list", async () => {
    const t = tables();
    t.invites = [{ id: "i1", email: "pending@x.org", track_slug: "code-along", status: "pending", sent_at: null }];
    t.allowed_signup_emails = [{ email: "listed@x.org", track_slug: "code-along" }];
    for (const email of ["b@x.org", "pending@x.org", "listed@x.org"]) {
      const ctx = ctxFor("admin");
      ctx.svc = fakeSvc(t);
      const out = await run(actionTools(ctx).propose_login_invite, { course: "code along", email });
      expect(out.proposed, email).toBe(true);
    }
  });

  it("does not treat a wildcard address as the invited one", async () => {
    const t = tables();
    t.invites = [{ id: "i1", email: "pending@x.org", track_slug: "code-along", status: "pending", sent_at: null }];
    for (const email of ["p_nding@x.org", "p%@x.org", "p*@x.org"]) {
      const ctx = ctxFor("admin");
      ctx.svc = fakeSvc(t);
      const out = await run(actionTools(ctx).propose_login_invite, { course: "code along", email });
      expect(out.proposed, email).toBeFalsy();
    }
    expect(stored.proposals).toHaveLength(0);
  });

  it("refuses a role that cannot make the change", async () => {
    const ctx = ctxFor("instructor");
    const out = await run(actionTools(ctx).propose_allowlist_add, { course: "code along", emails: ["new@x.org"] });
    expect(out.refused).toBeTruthy();
    expect(stored.proposals).toHaveLength(0);
  });

  it("does not find a course outside the host's programs", async () => {
    const ctx = ctxFor("admin");
    ctx.courses = [{ slug: "bgc-only", name: "BGC Only" }];
    const out = await run(actionTools(ctx).propose_course_visibility, { course: "bgc only", hide: true });
    expect(out.refused).toBeTruthy();
    expect(stored.proposals).toHaveLength(0);
  });
});
