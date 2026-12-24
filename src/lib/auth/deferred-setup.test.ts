import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabase, type Call } from "@/test-utils/supabase-mock";
import type { ProgramConfig } from "@/lib/programs/types";

const db = vi.hoisted(() => ({
  enrolled: [] as string[],
  allowlist: [] as { email: string; track_slug: string }[],
  invites: [] as { email: string; track_slug: string }[],
  archived: null as string | null,
  calls: [] as Call[],
}));

vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("@/lib/email", () => ({ sendWelcomeEmail: vi.fn() }));
vi.mock("@/lib/programs/brand", () => ({ orgForProgram: vi.fn() }));
vi.mock("@/lib/programs/server", () => ({ getProgramWithOverrides: async () => ({ tracks: [] }) }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () =>
    makeSupabase((table, _op, f) => {
      if (table === "programs") return { data: { id: "p1", slug: "other" } };
      if (table === "cohorts") return { data: { id: "c1" } };
      if (table === "track_overrides") return { data: { program_id: "p2", archived_at: db.archived } };
      if (table === "student_tracks") {
        return { data: db.enrolled.map((track_slug) => ({ track_slug })), count: db.enrolled.length };
      }
      const match = (r: { email: string; track_slug: string }) =>
        (f.email === undefined || r.email === f.email) && (f.track_slug === undefined || r.track_slug === f.track_slug);
      if (table === "allowed_signup_emails") {
        const rows = db.allowlist.filter(match);
        return { data: rows, count: rows.length, error: null };
      }
      if (table === "invites") return { data: db.invites.filter(match) };
      return { data: null };
    }, db.calls),
}));

import { completePendingSetup } from "./deferred-setup";

const EMAIL = "kid@example.test";
const program = {
  slug: "catalyst",
  requireInviteLink: true,
  tracks: [],
  defaultCohort: {},
} as unknown as ProgramConfig;

/** Slugs written to student_tracks by one setup run. */
async function enrolledBy(trackParam: string | null, cfg = program, email = EMAIL) {
  db.calls.length = 0;
  await completePendingSetup("u1", email, cfg, trackParam, "c1", "student", "2026-01-01");
  return db.calls
    .filter((c) => c.table === "student_tracks" && c.op === "upsert")
    .flatMap((c) => (c.args[0] as { track_slug: string }[]).map((r) => r.track_slug));
}

beforeEach(() => {
  db.enrolled = [];
  db.allowlist = [{ email: "someone@example.test", track_slug: "closed" }];
  db.invites = [];
  db.archived = null;
});

describe("completePendingSetup entitlement", () => {
  it("refuses a restricted course the learner is not listed for", async () => {
    expect(await enrolledBy("closed")).toEqual([]);
  });

  it("refuses an archived course with no allowlist", async () => {
    db.archived = "2026-01-01";
    expect(await enrolledBy("old")).toEqual([]);
  });

  it("enrolls an allowlisted learner", async () => {
    db.allowlist.push({ email: EMAIL, track_slug: "closed" });
    expect(await enrolledBy("closed")).toEqual(["closed"]);
  });

  it("enrolls an invited learner", async () => {
    db.invites.push({ email: EMAIL, track_slug: "closed" });
    expect(await enrolledBy("closed")).toEqual(["closed"]);
  });

  it("keeps an existing enrollment", async () => {
    db.enrolled = ["closed"];
    expect(await enrolledBy("closed")).toEqual(["closed"]);
  });

  it("enrolls anyone in a course with no allowlist, as the join page does", async () => {
    expect(await enrolledBy("open")).toEqual(["open"]);
  });

  it("enrolls BCC and BGC staff, as the join page does", async () => {
    expect(await enrolledBy("closed", program, "someone@wearebgc.org")).toEqual(["closed"]);
  });

  it("leaves invite-only courses out of the whole-program fallback", async () => {
    const openProgram = {
      ...program,
      requireInviteLink: false,
      tracks: [{ slug: "closed" }, { slug: "open" }],
    } as unknown as ProgramConfig;
    expect(await enrolledBy(null, openProgram)).toEqual(["open"]);
  });
});
