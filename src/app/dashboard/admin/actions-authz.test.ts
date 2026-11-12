import { beforeEach, describe, expect, it, vi } from "vitest";

// Probes the exported "use server" actions the way a hostile client can: with
// arguments the TypeScript signature would forbid, and with ids that belong to
// another program. requireManager/requireAdmin are stubbed to a program-A admin;
// the service client records every write.
type Write = { table: string; op: string; payload: unknown; filters: Record<string, unknown> };
const st = vi.hoisted(() => ({
  writes: [] as Write[],
  rows: {} as Record<string, Record<string, unknown> | null>,
  session: null as null | { userId: string; role: string; programId: string | null },
  studentGuard: "ok" as "ok" | "deny",
  trackEnrolled: [] as string[],
}));

function makeSvc() {
  return {
    from(table: string) {
      let op = "select";
      let payload: unknown;
      const filters: Record<string, unknown> = {};
      const q: Record<string, unknown> = {};
      const chain = () => q;
      for (const m of ["select", "order", "limit", "is", "or", "in"]) q[m] = chain;
      q.eq = (c: string, v: unknown) => {
        filters[c] = v;
        return q;
      };
      for (const m of ["insert", "update", "upsert", "delete"]) {
        q[m] = (p?: unknown) => {
          op = m;
          payload = p;
          return q;
        };
      }
      const done = () => {
        if (op !== "select") st.writes.push({ table, op, payload, filters: { ...filters } });
        return { data: st.rows[table] ?? null, error: null };
      };
      q.maybeSingle = async () => done();
      q.single = async () => done();
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve(done()).then(ok);
      return q;
    },
  };
}

const actor = () => ({ svc: makeSvc(), userId: "admin-1", role: "admin", programId: "progA", isMaster: false, grants: [] });

vi.mock("./actions-shared", () => ({
  requireManager: async () => actor(),
  requireAdmin: async () => actor(),
  requireCapability: async () => actor(),
  assertStudentInActorProgram: async () => {
    if (st.studentGuard === "deny") throw new Error("Not authorized for this student");
  },
  assertTrackInActorProgram: async () => {},
  resolveProgramForActor: async () => "progA",
  logAdminAccess: () => {},
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void fn }));
vi.mock("@/lib/mailchimp", () => ({ subscribeToNewsletter: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ notifyAnnouncement: vi.fn(), notifyFeedback: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendCertificateEmail: vi.fn() }));
vi.mock("@/lib/analytics/log-event", () => ({ logActivityEvent: vi.fn() }));
vi.mock("@/lib/ta-changes", () => ({
  learnerName: async () => "x",
  recordIfAssistant: async () => {},
  truncate: (s: string) => s,
}));
vi.mock("@/lib/auth/session", () => ({ getSessionContext: async () => st.session }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => makeSvc(), createClient: async () => makeSvc() }));
vi.mock("@/lib/programs/server", () => ({
  getProgramId: async () => "progA",
  resolveTrackProgram: async () => ({ program: { slug: "catalyst" } }),
  getProgram: async () => ({ slug: "catalyst" }),
}));

import { updateCohortAction, updateStudentAction } from "./actions-students";
import { addFeedback, deleteAnnouncement } from "./actions-misc";
import { getAllSessionContent, getSessionContent } from "./actions-tracks";

const lastWrite = (table: string) => st.writes.filter((w) => w.table === table).at(-1);

beforeEach(() => {
  st.writes = [];
  st.rows = {};
  st.session = null;
  st.studentGuard = "ok";
});

describe("updateStudentAction", () => {
  it("allows a name change", async () => {
    await updateStudentAction("s1", "first_name", "  Ada ");
    expect(lastWrite("students")?.payload).toEqual({ first_name: "Ada" });
  });

  it("refuses a student outside the actor's program", async () => {
    st.studentGuard = "deny";
    await expect(updateStudentAction("s1", "first_name", "Ada")).rejects.toThrow("Not authorized");
    expect(st.writes).toHaveLength(0);
  });

  it("never lets an admin set a role at or above their own", async () => {
    st.rows.students = { role: "student" };
    await expect(updateStudentAction("s1", "role", "super_admin")).rejects.toThrow("permission");
    await expect(updateStudentAction("admin-1", "role", "student")).rejects.toThrow("own role");
  });

  // AUDIT-BUG: `field` is only a TS union; at runtime any column name reaches .update({[field]: value}) (actions-students.ts:93-96), so an admin can write program_id to move a learner to another tenant. Expected: reject unknown fields.
  it.fails("rejects program_id as a field (cross-tenant move)", async () => {
    await expect(updateStudentAction("s1", "program_id" as never, "progB")).rejects.toThrow();
    expect(lastWrite("students")).toBeUndefined();
  });

  // AUDIT-BUG: same runtime hole lets an admin flip is_staff, which unlocks internal Lunch & Learn content.
  it.fails("rejects is_staff as a field", async () => {
    await expect(updateStudentAction("s1", "is_staff" as never, "true")).rejects.toThrow();
    expect(lastWrite("students")).toBeUndefined();
  });

  // AUDIT-BUG: same runtime hole lets an admin rewrite a learner's email, bypassing the role hierarchy used for field=role.
  it.fails("rejects email as a field", async () => {
    await expect(updateStudentAction("s1", "email" as never, "attacker@example.test")).rejects.toThrow();
    expect(lastWrite("students")).toBeUndefined();
  });
});

describe("updateCohortAction", () => {
  // AUDIT-BUG: actions-students.ts:233-240 updates cohorts by id with no program/track check (requireManager only proves a role somewhere), so a program-A admin can edit program B's cohort.
  it.fails("refuses a cohort that belongs to another program", async () => {
    st.rows.cohorts = { id: "c1", program_id: "progB", track_slug: "b-track" };
    await expect(updateCohortAction("c1", { display_name: "pwned" })).rejects.toThrow();
    expect(lastWrite("cohorts")).toBeUndefined();
  });

  // AUDIT-BUG: `data` is spread straight into .update(), so extra keys (track_slug, program_id) pass through at runtime.
  it.fails("drops keys outside display_name/start_date/total_weeks", async () => {
    st.rows.cohorts = { id: "c1", program_id: "progA" };
    await updateCohortAction("c1", { display_name: "ok", program_id: "progB", track_slug: "x" } as never).catch(() => {});
    const w = lastWrite("cohorts")?.payload as Record<string, unknown> | undefined;
    expect(w ? Object.keys(w).sort() : []).not.toContain("program_id");
  });
});

describe("announcement and feedback scoping", () => {
  // AUDIT-BUG: actions-misc.ts:194 deletes by id only; there is no program_id filter or ownership read, so any admin can delete another program's announcement.
  it.fails("deleteAnnouncement does not delete another program's row", async () => {
    st.rows.announcements = { id: "a1", program_id: "progB" };
    await deleteAnnouncement("a1").catch(() => {});
    expect(lastWrite("announcements")).toBeUndefined();
  });

  // AUDIT-BUG: actions-misc.ts:583 inserts feedback for any submission id with no check that the submission belongs to the actor's program.
  it.fails("addFeedback refuses a submission from another program", async () => {
    st.rows.submissions = { id: "sub1", program_id: "progB", track_slug: "b-track" };
    await addFeedback({ submissionId: "sub1", comment: "hi" }).catch(() => {});
    expect(lastWrite("submission_feedback")).toBeUndefined();
  });

  it("addFeedback requires a submission or reflection id", async () => {
    await expect(addFeedback({ comment: "x" })).rejects.toThrow("Must provide");
  });
});

describe("session content read gates", () => {
  const row = { id: "sc1", track: "secret-track", week_number: 1, meeting_link: "https://zoom.example.test/j/1" };

  it("returns nothing to an anonymous caller", async () => {
    st.rows.session_content = row;
    expect(await getSessionContent("secret-track", 1)).toBeNull();
    expect(await getAllSessionContent("secret-track")).toEqual([]);
  });

  // AUDIT-BUG: actions-tracks.ts:314 only checks that SOME session exists. A signed-in student with no enrollment in `secret-track` gets its meeting/recording links.
  it.fails("a student not enrolled in the track cannot read its session content", async () => {
    st.session = { userId: "stu", role: "student", programId: "progA" };
    st.rows.session_content = row;
    st.rows.student_tracks = null;
    expect(await getSessionContent("secret-track", 1)).toBeNull();
  });

  // AUDIT-BUG: actions-tracks.ts:362 same gap for the list variant (also trusts the browsing program id).
  it.fails("getAllSessionContent returns nothing to a non-enrolled student", async () => {
    st.session = { userId: "stu", role: "student", programId: "progA" };
    st.rows.session_content = row;
    st.rows.student_tracks = null;
    const out = await getAllSessionContent("secret-track");
    expect(Array.isArray(out) ? out : [out]).toHaveLength(0);
  });
});
