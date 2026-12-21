"use server";

import { revalidatePath } from "next/cache";
import { requireManager, resolveProgramForActor, assertTrackInActorProgram } from "../actions-shared";
import {
  isValidTimeZone, zonedLocalToUtc,
  type PolicyCourseType, type PolicyFields, type PolicyRequirementMode,
} from "@/lib/mvp/reporting-policy";
import { approveOpen, saveDraft, submitDraft } from "@/lib/mvp/reporting-policy-store";

// Saving and submitting are for course managers. Approving is the same gate
// (admin or super admin, bound to their own program): instructors never reach
// it, and requireManager redirects a super admin who is previewing as a student,
// so preview is a real restriction rather than a hidden button.
const requirePolicyManager = requireManager;

export type PolicyFormInput = {
  courseType: PolicyCourseType | "";
  schedule: string;
  timeZone: string;
  requirementMode: PolicyRequirementMode | "";
  /** dueLocal is entered in the course time zone: YYYY-MM-DDTHH:mm. */
  assignments: { label: string; week: string; dueLocal: string }[];
  attendanceThreshold: string;
  approverName: string;
  briefUrl: string;
};

export type PolicyResult = { success: true } | { success: false; error: string };

const COURSE_TYPES = ["cohort", "self_paced", "single_event"];
const MODES = ["attendance_only", "attendance_and_work"];

function parseInput(input: PolicyFormInput): { ok: true; fields: PolicyFields } | { ok: false; error: string } {
  const zone = input.timeZone.trim();
  if (zone && !isValidTimeZone(zone)) return { ok: false, error: "That time zone is not recognized." };
  if (input.courseType && !COURSE_TYPES.includes(input.courseType)) return { ok: false, error: "Choose a valid format." };
  if (input.requirementMode && !MODES.includes(input.requirementMode)) return { ok: false, error: "Choose a valid requirement." };
  const brief = input.briefUrl.trim();
  if (brief && !/^https:\/\/\S+$/.test(brief)) return { ok: false, error: "The brief link must start with https://." };

  const rows = input.assignments.filter((row) => row.label.trim() || row.week.trim() || row.dueLocal.trim());
  const assignments = [];
  for (const row of rows) {
    const week = Number(row.week);
    const dueAt = zone ? zonedLocalToUtc(row.dueLocal, zone) : null;
    if (!row.label.trim() || !Number.isInteger(week) || week < 1 || !dueAt) {
      return { ok: false, error: "Each required item needs a label, a week and a due date, with a time zone set." };
    }
    assignments.push({ id: `week-${week}`, label: row.label.trim(), weekNumber: week, dueAt });
  }
  const threshold = input.attendanceThreshold.trim() === "" ? null : Number(input.attendanceThreshold);
  if (threshold !== null && (!Number.isFinite(threshold) || threshold <= 0 || threshold > 100)) {
    return { ok: false, error: "Minimum percent must be between 1 and 100." };
  }
  return {
    ok: true,
    fields: {
      courseType: (input.courseType || null) as PolicyCourseType | null,
      schedule: input.schedule.trim() || null,
      timeZone: zone || null,
      requirementMode: (input.requirementMode || null) as PolicyRequirementMode | null,
      // Work mode keeps its list (possibly empty = still unconfirmed); null stays null.
      requiredAssignments: input.requirementMode === "attendance_and_work" ? assignments : null,
      attendanceThreshold: threshold,
      approverName: input.approverName.trim() || null,
      briefUrl: brief || null,
    },
  };
}

async function authorize(programSlug: string, trackSlug: string) {
  const actor = await requirePolicyManager();
  const programId = await resolveProgramForActor(actor, actor.svc, programSlug);
  await assertTrackInActorProgram(actor, actor.svc, trackSlug);
  return { actor, ref: { programId, trackSlug } };
}

function revalidate(trackSlug: string) {
  revalidatePath(`/dashboard/admin/programs/${trackSlug}/edit`);
  revalidatePath("/dashboard/admin");
  revalidatePath("/dashboard/admin/mvp");
}

export async function saveReportingPolicyAction(programSlug: string, trackSlug: string, input: PolicyFormInput): Promise<PolicyResult> {
  const { actor, ref } = await authorize(programSlug, trackSlug);
  const parsed = parseInput(input);
  if (!parsed.ok) return { success: false, error: parsed.error };
  const saved = await saveDraft(actor.svc, ref, parsed.fields, actor.userId);
  if (!saved.ok) return { success: false, error: saved.error };
  revalidate(trackSlug);
  return { success: true };
}

export async function submitReportingPolicyAction(programSlug: string, trackSlug: string, input: PolicyFormInput): Promise<PolicyResult> {
  const { actor, ref } = await authorize(programSlug, trackSlug);
  const parsed = parseInput(input);
  if (!parsed.ok) return { success: false, error: parsed.error };
  const saved = await saveDraft(actor.svc, ref, parsed.fields, actor.userId);
  if (!saved.ok) return { success: false, error: saved.error };
  const submitted = await submitDraft(actor.svc, ref);
  if (!submitted.ok) return { success: false, error: submitted.error };
  revalidate(trackSlug);
  return { success: true };
}

export async function approveReportingPolicyAction(programSlug: string, trackSlug: string, input: PolicyFormInput): Promise<PolicyResult> {
  const { actor, ref } = await authorize(programSlug, trackSlug);
  const parsed = parseInput(input);
  if (!parsed.ok) return { success: false, error: parsed.error };
  // Persist the latest edits as the open version first, so approval acts on what the approver saw.
  const saved = await saveDraft(actor.svc, ref, parsed.fields, actor.userId);
  if (!saved.ok) return { success: false, error: saved.error };
  const approved = await approveOpen(actor.svc, ref, parsed.fields, actor.userId);
  if (!approved.ok) return { success: false, error: approved.error };
  revalidate(trackSlug);
  return { success: true };
}

