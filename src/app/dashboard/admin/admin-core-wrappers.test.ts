import { beforeEach, describe, expect, it, vi } from "vitest";

// The admin server actions that wrap the shared cores (also called by the Slack
// agent). Each wrapper must: require an admin first, hand the core that actor,
// and let the core revalidate. Real cores run; only the edges are mocked.
const st = vi.hoisted(() => ({
  admin: true,
  revalidated: [] as string[],
  inserts: [] as { table: string; payload: unknown }[],
  updates: [] as { table: string; payload: unknown }[],
  upserts: [] as { table: string; payload: unknown }[],
  after: [] as unknown[],
}));

function makeSvc() {
  return {
    from(table: string) {
      const q: Record<string, unknown> = {};
      const chain = () => q;
      for (const m of ["select", "eq", "is", "in", "order", "limit"]) q[m] = chain;
      q.insert = (payload: unknown) => (st.inserts.push({ table, payload }), q);
      q.update = (payload: unknown) => (st.updates.push({ table, payload }), q);
      q.upsert = (payload: unknown) => (st.upserts.push({ table, payload }), q);
      q.maybeSingle = async () => ({ data: null, error: null });
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
      return q;
    },
  };
}

const actor = () => ({ svc: makeSvc(), userId: "admin-1", role: "admin", programId: "progA", isMaster: false, grants: [] });

vi.mock("./actions-shared", () => ({
  requireAdmin: async () => {
    if (!st.admin) throw new Error("Not authorized");
    return actor();
  },
  requireManager: async () => actor(),
  requireCapability: async () => actor(),
  assertTrackInActorProgram: async () => {},
  resolveProgramForActor: async () => "progA",
  logAdminAccess: () => {},
}));
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => void st.revalidated.push(p) }));
vi.mock("next/server", () => ({ after: (fn: unknown) => void st.after.push(fn) }));
vi.mock("@/lib/notifications", () => ({ notifyAnnouncement: vi.fn(), notifyFeedback: vi.fn() }));
vi.mock("@/lib/push", () => ({ sendPushToTrack: vi.fn() }));
vi.mock("@/lib/contact-sync", () => ({ enqueueContactSync: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendCertificateEmail: vi.fn() }));
vi.mock("@/lib/analytics/log-event", () => ({ logActivityEvent: vi.fn() }));
vi.mock("@/lib/ta-changes", () => ({
  recordIfAssistant: async () => {},
  isAssistantOn: async () => false,
  changedFields: () => [],
  recordTaChange: async () => {},
  listPhrase: () => "",
  learnerName: async () => "x",
  truncate: (s: string) => s,
  OVERVIEW_FIELD_LABELS: {},
  SESSION_FIELD_LABELS: {},
}));
vi.mock("@/lib/auth/session", () => ({ getSessionContext: async () => null }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => makeSvc(), createClient: async () => makeSvc() }));
vi.mock("@/lib/programs/server", () => ({
  getProgramId: async () => "progA",
  resolveTrackProgram: async () => ({ program: { slug: "catalyst" } }),
  getProgram: async () => ({ slug: "catalyst" }),
}));

import { createAnnouncement } from "./actions-misc";
import { saveTrackOverview } from "./actions-tracks";

beforeEach(() => {
  st.admin = true;
  st.revalidated = [];
  st.inserts = [];
  st.updates = [];
  st.upserts = [];
  st.after = [];
});

describe("createAnnouncement wrapper", () => {
  const data = { programSlug: "catalyst", trackSlug: "sec-plus", message: "Hello", expiresAt: "2026-12-10T00:00:00.000Z" };

  it("requires an admin before touching the core", async () => {
    st.admin = false;
    await expect(createAnnouncement(data)).rejects.toThrow("Not authorized");
    expect(st.inserts).toEqual([]);
    expect(st.after).toEqual([]);
  });

  it("passes the admin actor to the core, which inserts and queues email and push", async () => {
    await createAnnouncement(data);
    expect(st.inserts[0]).toMatchObject({ table: "announcements", payload: { program_id: "progA", track_slug: "sec-plus", instructor_id: "admin-1", message: "Hello" } });
    expect(st.after).toHaveLength(2);
  });

  it("revalidates the dashboard", async () => {
    await createAnnouncement(data);
    expect(st.revalidated).toContain("/dashboard");
  });
});

describe("saveTrackOverview wrapper", () => {
  it("requires an admin before touching the core", async () => {
    st.admin = false;
    await expect(saveTrackOverview("sec-plus", { name: "X" }, "catalyst")).rejects.toThrow("Not authorized");
    expect(st.upserts).toEqual([]);
  });

  it("passes the admin actor to the core, which upserts (no compare-and-swap on the admin path)", async () => {
    await saveTrackOverview("sec-plus", { name: "Security+ Prep" }, "catalyst");
    expect(st.upserts[0]).toMatchObject({ table: "track_overrides", payload: { program_id: "progA", track_slug: "sec-plus", name: "Security+ Prep", updated_by: "admin-1" } });
    expect(st.updates).toEqual([]);
  });

  it("revalidates every page that shows course metadata", async () => {
    await saveTrackOverview("sec-plus", { name: "Security+ Prep" }, "catalyst");
    expect(st.revalidated).toEqual(expect.arrayContaining(["/dashboard", "/dashboard/track/sec-plus", "/dashboard/admin", "/join/catalyst"]));
  });
});
