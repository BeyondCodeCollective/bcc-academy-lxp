import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getMvpOfferingActiveConfig, toMvpActiveRule } from "./active-config";
import {
  approvedRowsToConfigs, missingForApproval, planApproval, planDraftSave, policyPrefillFromDraft,
  utcToZonedLocal, zonedLocalToUtc, EMPTY_POLICY_FIELDS,
  type PolicyFields, type PolicyRow,
} from "./reporting-policy";
import { approveOpen, loadApprovedActiveConfigs, loadPolicyView, saveDraft, submitDraft } from "./reporting-policy-store";

const ref = { programId: "p1", trackSlug: "alpha" };
const work = [{ id: "a1", label: "Project", weekNumber: 2, dueAt: "2026-10-10T03:59:00Z" }];
const complete: PolicyFields = {
  courseType: "cohort", schedule: "Weekly", timeZone: "America/New_York", requirementMode: "attendance_and_work",
  requiredAssignments: work, attendanceThreshold: 80, approverName: "Program Owner", briefUrl: "https://example.test/brief",
};

// Minimal in-memory double for course_reporting_policies, including the
// atomic approval function.
function fakeDb() {
  const rows: Record<string, unknown>[] = [];
  const filters = (items: Record<string, unknown>[], f: Array<[string, string, unknown]>) =>
    items.filter((row) => f.every(([op, key, value]) => op === "eq" ? row[key] === value : (value as unknown[]).includes(row[key])));
  const db = {
    rows, requests: [] as Array<Array<[string, string, unknown]>>,
    from() {
      const f: Array<[string, string, unknown]> = [];
      let mode: "select" | "update" | "insert" = "select";
      let patch: Record<string, unknown> = {};
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (k: string, v: unknown) => { f.push(["eq", k, v]); return chain; },
        in: (k: string, v: unknown[]) => { f.push(["in", k, v]); return chain; },
        order: () => chain,
        update: (p: Record<string, unknown>) => { mode = "update"; patch = p; return chain; },
        insert: (p: Record<string, unknown>) => { mode = "insert"; patch = { id: `row${rows.length + 1}`, ...p }; return chain; },
        single: async () => { rows.push(patch); return { data: patch, error: null }; },
        then: (resolve: (value: unknown) => void) => {
          db.requests.push(f);
          if (mode === "update") { filters(rows, f).forEach((row) => Object.assign(row, patch)); resolve({ data: null, error: null }); }
          else {
            const data = filters(rows, f).sort((a, b) => (b.version as number) - (a.version as number));
            resolve({ data, error: null });
          }
        },
      };
      return chain;
    },
    async rpc(_name: string, args: { p_policy_id: string; p_approved_by: string }) {
      const target = rows.find((row) => row.id === args.p_policy_id)!;
      rows.filter((row) => row.program_id === target.program_id && row.track_slug === target.track_slug && row.status === "approved")
        .forEach((row) => { row.status = "superseded"; });
      Object.assign(target, { status: "approved", approved_by: args.p_approved_by });
      return { error: null };
    },
  };
  return db;
}
const asClient = (db: ReturnType<typeof fakeDb>) => db as unknown as SupabaseClient;

const row = (over: Partial<PolicyRow>): PolicyRow => ({
  id: "r", program_id: "p1", track_slug: "alpha", version: 1, status: "approved", source: "manual",
  course_type: "cohort", schedule: "Weekly", time_zone: "America/New_York", requirement_mode: "attendance_and_work",
  required_assignments: work, attendance_threshold: 80, submission_grace_days: 14, approver_name: "Owner",
  approved_by: "u", approved_at: "2026-10-01T00:00:00Z", brief_url: "https://example.test/brief", ...over,
});

describe("dashboard loader gating", () => {
  const slugs = new Map([["p1", "bgc"]]);

  it("maps an approved row to the single active config consumer", () => {
    const configs = approvedRowsToConfigs([row({})], slugs);
    expect(configs).toHaveLength(1);
    expect(toMvpActiveRule(getMvpOfferingActiveConfig("bgc", "alpha", configs)))
      .toEqual({ kind: "cohort", attendanceThreshold: 80, submissionsRequired: true });
  });

  it.each(["draft", "submitted", "superseded"] as const)("never maps a %s row", (status) => {
    expect(approvedRowsToConfigs([row({ status })], slugs)).toEqual([]);
  });

  it("a missing row yields no rule, never zero and never attendance-only", () => {
    const configs = approvedRowsToConfigs([], slugs);
    expect(getMvpOfferingActiveConfig("bgc", "alpha", configs)).toBeNull();
    expect(toMvpActiveRule(null)).toBeNull();
  });

  it("keeps null (unconfirmed) distinct from [] (confirmed no required work)", () => {
    const unconfirmed = approvedRowsToConfigs([row({ required_assignments: null })], slugs);
    expect(toMvpActiveRule(unconfirmed[0])).toBeNull();
    const none = approvedRowsToConfigs([row({ requirement_mode: "attendance_only", required_assignments: [] })], slugs);
    expect(toMvpActiveRule(none[0])).toEqual({ kind: "cohort", attendanceThreshold: 80, submissionsRequired: false });
  });

  it("scopes by program: another program's policy is not reused for the same slug", () => {
    const configs = approvedRowsToConfigs([row({})], slugs);
    expect(getMvpOfferingActiveConfig("forte", "alpha", configs)).toBeNull();
  });

  it("drops a row that fails shared validation instead of guessing", () => {
    const bad = row({ required_assignments: [{ id: "a1", label: "x", weekNumber: 1, dueAt: "tomorrow" }] });
    expect(approvedRowsToConfigs([bad], slugs)).toEqual([]);
  });

  it("maps a single event without requirement fields", () => {
    const configs = approvedRowsToConfigs([row({ course_type: "single_event", requirement_mode: null, required_assignments: null, attendance_threshold: null, submission_grace_days: null })], slugs);
    expect(toMvpActiveRule(configs[0])).toEqual({ kind: "single_event" });
  });

  it("the loader asks the database for approved rows only", async () => {
    const db = fakeDb();
    db.rows.push(row({ id: "d", status: "draft", version: 2 }), row({ id: "a" }));
    const configs = await loadApprovedActiveConfigs(asClient(db), [{ id: "p1", slug: "bgc" }]);
    expect(db.requests[0]).toContainEqual(["eq", "status", "approved"]);
    expect(configs).toHaveLength(1);
  });
});

describe("approval requirements", () => {
  it("accepts a complete policy", () => expect(missingForApproval(complete)).toEqual([]));

  it("lists every missing field for a blank policy", () => {
    expect(missingForApproval(EMPTY_POLICY_FIELDS)).toEqual(["format", "schedule", "time zone", "approver name", "brief link"]);
  });

  it("requires named work in work mode and a real time zone", () => {
    expect(missingForApproval({ ...complete, requiredAssignments: [] })).toContain("required work");
    expect(missingForApproval({ ...complete, timeZone: "Mars/Base" })).toContain("time zone");
  });

  it("does not demand requirement fields for a single event", () => {
    expect(missingForApproval({ ...complete, courseType: "single_event", requirementMode: null, requiredAssignments: null })).toEqual([]);
  });

  it("converts course-time-zone entries to UTC across DST and back", () => {
    expect(zonedLocalToUtc("2026-10-09T23:59", "America/New_York")).toBe("2026-10-10T03:59:00Z");
    expect(zonedLocalToUtc("2026-12-09T23:59", "America/New_York")).toBe("2026-12-10T04:59:00Z");
    expect(utcToZonedLocal("2026-12-10T04:59:00Z", "America/New_York")).toBe("2026-12-09T23:59");
    expect(zonedLocalToUtc("garbage", "America/New_York")).toBeNull();
  });
});

describe("draft, approve, supersede transitions", () => {
  it("plans an in-place save for an open draft and a new version otherwise", () => {
    expect(planDraftSave([])).toEqual({ kind: "insert", version: 1 });
    expect(planDraftSave([{ id: "x", version: 1, status: "approved" }])).toEqual({ kind: "insert", version: 2 });
    expect(planDraftSave([{ id: "x", version: 1, status: "approved" }, { id: "y", version: 2, status: "draft" }])).toEqual({ kind: "update", id: "y" });
  });

  it("refuses to approve an incomplete or already-approved version", () => {
    expect(planApproval({ status: "draft" }, EMPTY_POLICY_FIELDS, []).ok).toBe(false);
    expect(planApproval({ status: "approved" }, complete, []).ok).toBe(false);
    expect(planApproval({ status: "draft" }, complete, [{ id: "old", status: "approved" }])).toEqual({ ok: true, supersedeIds: ["old"] });
  });

  it("keeps the approved version live while a new draft is edited, then supersedes it", async () => {
    const db = fakeDb();
    const client = asClient(db);
    const programs = [{ id: "p1", slug: "bgc" }];

    // Partial draft saves freely and feeds nothing.
    expect((await saveDraft(client, ref, { ...EMPTY_POLICY_FIELDS, schedule: "TBD" }, "u1")).ok).toBe(true);
    expect(await loadApprovedActiveConfigs(client, programs)).toEqual([]);
    expect((await approveOpen(client, ref, EMPTY_POLICY_FIELDS, "u1")).ok).toBe(false);

    // Complete, submit, approve.
    await saveDraft(client, ref, complete, "u1");
    expect((await submitDraft(client, ref)).ok).toBe(true);
    expect(db.rows).toHaveLength(1);
    expect((await approveOpen(client, ref, complete, "u1")).ok).toBe(true);
    expect((await loadApprovedActiveConfigs(client, programs))).toHaveLength(1);

    // Editing creates version 2 as a draft; version 1 keeps feeding the dashboard.
    await saveDraft(client, ref, { ...complete, attendanceThreshold: 90 }, "u1");
    expect(db.rows.map((r) => [r.version, r.status])).toEqual([[1, "approved"], [2, "draft"]]);
    const live = await loadApprovedActiveConfigs(client, programs);
    expect(live[0]).toMatchObject({ attendanceThreshold: 80 });
    expect((await loadPolicyView(client, ref)).approvedVersion).toBe(1);

    // Approving version 2 supersedes version 1.
    expect((await approveOpen(client, ref, { ...complete, attendanceThreshold: 90 }, "u1")).ok).toBe(true);
    expect(db.rows.map((r) => [r.version, r.status])).toEqual([[1, "superseded"], [2, "approved"]]);
    expect((await loadApprovedActiveConfigs(client, programs))[0]).toMatchObject({ attendanceThreshold: 90 });
  });

  it("attendance-only is stored as confirmed no required work", async () => {
    const db = fakeDb();
    await saveDraft(asClient(db), ref, { ...complete, requirementMode: "attendance_only", requiredAssignments: null }, "u1");
    expect(db.rows[0].required_assignments).toEqual([]);
  });
});

describe("AI pre-fill", () => {
  it("fills only what the source states and never work or deadlines", () => {
    const prefill = policyPrefillFromDraft({
      sessions: [{ date: "2026-10-01", time: "18:00" }, { date: "2026-10-08", time: "18:00" }], missing: [], timezoneStated: true,
    }, "America/New_York");
    expect(prefill).toMatchObject({ courseType: "cohort", timeZone: "America/New_York" });
    expect(Object.keys(prefill).sort()).toEqual(["courseType", "schedule", "timeZone"]);
  });

  it("leaves everything blank when the source states nothing", () => {
    expect(policyPrefillFromDraft({ sessions: [], missing: ["sessions"], timezoneStated: false }, "America/New_York")).toEqual({});
  });
});
