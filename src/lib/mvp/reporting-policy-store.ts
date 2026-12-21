import type { SupabaseClient } from "@supabase/supabase-js";
import {
  approvedRowsToConfigs, fieldsToColumns, missingForApproval, planApproval, planDraftSave, rowToFields,
  EMPTY_POLICY_FIELDS,
  type PolicyFields, type PolicyRow,
} from "./reporting-policy";
import type { MvpOfferingActiveConfig } from "./active-config";

const COLUMNS = "id, program_id, track_slug, version, status, source, course_type, schedule, time_zone, requirement_mode, required_assignments, attendance_threshold, submission_grace_days, approver_name, approved_by, approved_at, brief_url";

/** Dashboard loader: approved rows only. A missing row or a draft yields no config. */
export async function loadApprovedActiveConfigs(
  db: SupabaseClient, programs: readonly { id: string; slug: string }[],
): Promise<MvpOfferingActiveConfig[]> {
  if (programs.length === 0) return [];
  const { data, error } = await db.from("course_reporting_policies").select(COLUMNS)
    .eq("status", "approved").in("program_id", programs.map((program) => program.id));
  if (error) throw new Error("Unable to load reporting policies.");
  return approvedRowsToConfigs((data ?? []) as PolicyRow[], new Map(programs.map((program) => [program.id, program.slug])));
}

export type CourseRef = { programId: string; trackSlug: string };

async function versionsOf(db: SupabaseClient, ref: CourseRef): Promise<PolicyRow[]> {
  const { data, error } = await db.from("course_reporting_policies").select(COLUMNS)
    .eq("program_id", ref.programId).eq("track_slug", ref.trackSlug).order("version", { ascending: false });
  if (error) throw new Error("Unable to load the reporting policy.");
  return (data ?? []) as PolicyRow[];
}

export type PolicyView = {
  /** The version being edited: the open draft, else a copy of the approved one, else blank. */
  editing: { status: PolicyRow["status"] | "none"; version: number | null; fields: PolicyFields };
  /** Version the dashboard uses today, if any. */
  approvedVersion: number | null;
};

export async function loadPolicyView(db: SupabaseClient, ref: CourseRef): Promise<PolicyView> {
  const rows = await versionsOf(db, ref);
  const open = rows.find((row) => row.status === "draft" || row.status === "submitted");
  const approved = rows.find((row) => row.status === "approved");
  const shown = open ?? approved;
  return {
    editing: shown
      ? { status: shown.status, version: shown.version, fields: rowToFields(shown) }
      : { status: "none", version: null, fields: EMPTY_POLICY_FIELDS },
    approvedVersion: approved?.version ?? null,
  };
}

/** Per-course status for lists: one small query, no policy bodies. */
export async function loadPolicyStatuses(db: SupabaseClient, programId: string): Promise<Map<string, PolicyRow["status"]>> {
  const { data, error } = await db.from("course_reporting_policies").select("track_slug, status")
    .eq("program_id", programId).in("status", ["approved", "draft", "submitted"]);
  if (error) throw new Error("Unable to load reporting policy status.");
  const result = new Map<string, PolicyRow["status"]>();
  for (const row of (data ?? []) as { track_slug: string; status: PolicyRow["status"] }[]) {
    if (row.status === "approved" || !result.has(row.track_slug)) result.set(row.track_slug, row.status);
  }
  return result;
}

/** Save into the open draft, or start a new draft version. Never touches the approved row. */
export async function saveDraft(
  db: SupabaseClient, ref: CourseRef, fields: PolicyFields, userId: string, source: PolicyRow["source"] = "manual",
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const rows = await versionsOf(db, ref);
  const plan = planDraftSave(rows);
  // A saved edit returns to draft: a submitted version must be submitted again.
  const columns = { ...fieldsToColumns(fields), status: "draft", updated_at: new Date().toISOString() };
  if (plan.kind === "update") {
    const { error } = await db.from("course_reporting_policies").update(columns).eq("id", plan.id);
    return error ? { ok: false, error: "Could not save the policy." } : { ok: true, id: plan.id };
  }
  const { data, error } = await db.from("course_reporting_policies").insert({
    ...columns, program_id: ref.programId, track_slug: ref.trackSlug, version: plan.version, source, created_by: userId,
  }).select("id").single<{ id: string }>();
  return error || !data ? { ok: false, error: "Could not save the policy." } : { ok: true, id: data.id };
}

export async function submitDraft(db: SupabaseClient, ref: CourseRef): Promise<{ ok: true } | { ok: false; error: string }> {
  const open = (await versionsOf(db, ref)).find((row) => row.status === "draft");
  if (!open) return { ok: false, error: "There is no draft to submit." };
  const missing = missingForApproval(rowToFields(open), { needsApprover: false });
  if (missing.length) return { ok: false, error: `Submitting needs: ${missing.join(", ")}.` };
  const { error } = await db.from("course_reporting_policies").update({ status: "submitted", updated_at: new Date().toISOString() }).eq("id", open.id);
  return error ? { ok: false, error: "Could not submit the policy." } : { ok: true };
}

/** Write the latest fields, then approve atomically (the database supersedes the live version). */
export async function approveOpen(
  db: SupabaseClient, ref: CourseRef, fields: PolicyFields, userId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const rows = await versionsOf(db, ref);
  const open = rows.find((row) => row.status === "draft" || row.status === "submitted");
  if (!open) return { ok: false, error: "There is nothing to approve." };
  const plan = planApproval(open, fields, rows.filter((row) => row.id !== open.id));
  if (!plan.ok) return plan;
  const { error: writeError } = await db.from("course_reporting_policies")
    .update({ ...fieldsToColumns(fields), updated_at: new Date().toISOString() }).eq("id", open.id);
  if (writeError) return { ok: false, error: "Could not save the policy." };
  const { error } = await db.rpc("approve_course_reporting_policy", { p_policy_id: open.id, p_approved_by: userId });
  return error ? { ok: false, error: "Could not approve the policy." } : { ok: true };
}

export { missingForApproval };
