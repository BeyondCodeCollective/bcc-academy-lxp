import { MVP_ACTIVE_DEFAULTS, validateMvpActiveConfigs } from "./active-config";
import type { MvpOfferingActiveConfig, MvpRequiredAssignment } from "./active-config";

// Pure rules for course reporting policies (issue #1540). The table stores one
// row per version; these helpers decide what a row means and which transitions
// are allowed. The dashboard consumes only approved rows via
// toActiveConfig -> toMvpActiveRule, so that stays the single consumer.

export type PolicyStatus = "draft" | "submitted" | "approved" | "superseded";
export type PolicyCourseType = "cohort" | "self_paced" | "single_event";
export type PolicyRequirementMode = "attendance_only" | "attendance_and_work";

export type PolicyRow = {
  id: string;
  program_id: string;
  track_slug: string;
  version: number;
  status: PolicyStatus;
  source: "manual" | "ai_prefill";
  course_type: PolicyCourseType | null;
  schedule: string | null;
  time_zone: string | null;
  requirement_mode: PolicyRequirementMode | null;
  required_assignments: MvpRequiredAssignment[] | null;
  attendance_threshold: number | null;
  submission_grace_days: number | null;
  approver_name: string | null;
  approved_by: string | null;
  approved_at: string | null;
  brief_url: string | null;
};

/** The fields an editor controls. Everything is optional in a draft. */
export type PolicyFields = {
  courseType: PolicyCourseType | null;
  schedule: string | null;
  timeZone: string | null;
  requirementMode: PolicyRequirementMode | null;
  requiredAssignments: MvpRequiredAssignment[] | null;
  attendanceThreshold: number | null;
  approverName: string | null;
  briefUrl: string | null;
};

export const EMPTY_POLICY_FIELDS: PolicyFields = {
  courseType: null, schedule: null, timeZone: null, requirementMode: null,
  requiredAssignments: null, attendanceThreshold: MVP_ACTIVE_DEFAULTS.attendanceThreshold,
  approverName: null, briefUrl: null,
};

const text = (value: string | null | undefined) => (value ?? "").trim();

export function isValidTimeZone(zone: string): boolean {
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); return zone.length > 0; } catch { return false; }
}

function zoneOffsetMs(instant: number, zone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(instant));
  const get = (type: string) => Number(parts.find((part) => part.type === type)!.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - Math.floor(instant / 1000) * 1000;
}

/** "YYYY-MM-DDTHH:mm" entered in the course time zone -> "YYYY-MM-DDTHH:mm:00Z". */
export function zonedLocalToUtc(local: string, zone: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!match || !isValidTimeZone(zone)) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const asUtc = Date.UTC(year, month - 1, day, hour, minute);
  // Two passes settle the offset across a DST boundary.
  let instant = asUtc - zoneOffsetMs(asUtc, zone);
  instant = asUtc - zoneOffsetMs(instant, zone);
  const date = new Date(instant);
  return Number.isFinite(date.getTime()) ? date.toISOString().replace(/\.\d{3}Z$/, "Z") : null;
}

/** UTC instant -> "YYYY-MM-DDTHH:mm" in the course time zone, for editing. */
export function utcToZonedLocal(utc: string, zone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(utc));
  const get = (type: string) => parts.find((part) => part.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

/** Everything approval needs that a draft may lack. Empty array = approvable. */
export function missingForApproval(fields: PolicyFields, { needsApprover = true } = {}): string[] {
  const missing: string[] = [];
  if (!fields.courseType) missing.push("format");
  if (!text(fields.schedule)) missing.push("schedule");
  if (!text(fields.timeZone) || !isValidTimeZone(text(fields.timeZone))) missing.push("time zone");
  if (needsApprover && !text(fields.approverName)) missing.push("approver name");
  if (!text(fields.briefUrl)) missing.push("brief link");
  if (fields.courseType && fields.courseType !== "single_event") {
    if (!fields.requirementMode) missing.push("requirements");
    if (fields.requirementMode === "attendance_and_work" && !fields.requiredAssignments?.length) missing.push("required work");
    if (fields.attendanceThreshold === null) missing.push("minimum percent");
  }
  if (!missing.includes("required work") && fields.requiredAssignments) {
    // Shared validation with the dashboard config: ids, weeks, UTC due dates.
    try {
      validateMvpActiveConfigs([{
        programSlug: "p", courseSlug: "c", kind: "cohort",
        attendanceThreshold: fields.attendanceThreshold ?? MVP_ACTIVE_DEFAULTS.attendanceThreshold,
        submissionGraceDays: MVP_ACTIVE_DEFAULTS.submissionGraceDays,
        requiredAssignments: fields.requiredAssignments,
      }]);
    } catch { missing.push("valid required work"); }
  }
  return missing;
}

export function rowToFields(row: PolicyRow): PolicyFields {
  return {
    courseType: row.course_type, schedule: row.schedule, timeZone: row.time_zone,
    requirementMode: row.requirement_mode, requiredAssignments: row.required_assignments,
    attendanceThreshold: row.attendance_threshold, approverName: row.approver_name, briefUrl: row.brief_url,
  };
}

/** Column values for a write. Attendance-only is confirmed "no required work". */
export function fieldsToColumns(fields: PolicyFields) {
  const attendanceOnly = fields.requirementMode === "attendance_only";
  return {
    course_type: fields.courseType,
    schedule: text(fields.schedule) || null,
    time_zone: text(fields.timeZone) || null,
    requirement_mode: fields.requirementMode,
    required_assignments: attendanceOnly ? [] : fields.requiredAssignments,
    attendance_threshold: fields.attendanceThreshold,
    submission_grace_days: fields.courseType && fields.courseType !== "single_event" ? MVP_ACTIVE_DEFAULTS.submissionGraceDays : null,
    approver_name: text(fields.approverName) || null,
    brief_url: text(fields.briefUrl) || null,
  };
}

/**
 * Map an APPROVED row to the dashboard's config shape. Anything else maps to
 * null, which the dashboard shows as "Missing approved ... policy mapping".
 */
export function toActiveConfig(row: PolicyRow, programSlug: string): MvpOfferingActiveConfig | null {
  if (row.status !== "approved" || !row.course_type) return null;
  const base = { programSlug, courseSlug: row.track_slug };
  if (row.course_type === "single_event") return { ...base, kind: "single_event" };
  if (row.attendance_threshold === null || row.submission_grace_days === null) return null;
  return {
    ...base, kind: "cohort",
    attendanceThreshold: Number(row.attendance_threshold),
    submissionGraceDays: row.submission_grace_days,
    // null stays "unconfirmed"; [] stays "confirmed no required work".
    requiredAssignments: row.required_assignments,
  };
}

/** Build the list the loader hands to getMvpOfferingActiveConfig. Drops rows that fail validation. */
export function approvedRowsToConfigs(rows: PolicyRow[], programSlugById: ReadonlyMap<string, string>): MvpOfferingActiveConfig[] {
  const configs: MvpOfferingActiveConfig[] = [];
  for (const row of rows) {
    const slug = programSlugById.get(row.program_id);
    const config = slug ? toActiveConfig(row, slug) : null;
    if (!config) continue;
    try { validateMvpActiveConfigs([config]); } catch { continue; }
    configs.push(config);
  }
  return configs;
}

export type SavePlan =
  | { kind: "update"; id: string }
  | { kind: "insert"; version: number };

/** Saving edits the open draft in place; otherwise it opens a new version. */
export function planDraftSave(existing: Pick<PolicyRow, "id" | "version" | "status">[]): SavePlan {
  const open = existing.find((row) => row.status === "draft" || row.status === "submitted");
  if (open) return { kind: "update", id: open.id };
  return { kind: "insert", version: Math.max(0, ...existing.map((row) => row.version)) + 1 };
}

export type ApprovalPlan =
  | { ok: true; supersedeIds: string[] }
  | { ok: false; error: string };

export function planApproval(target: Pick<PolicyRow, "status">, fields: PolicyFields, others: Pick<PolicyRow, "id" | "status">[]): ApprovalPlan {
  if (target.status !== "draft" && target.status !== "submitted") {
    return { ok: false, error: "Only an open version can be approved." };
  }
  const missing = missingForApproval(fields);
  if (missing.length) return { ok: false, error: `Approval needs: ${missing.join(", ")}.` };
  return { ok: true, supersedeIds: others.filter((row) => row.status === "approved").map((row) => row.id) };
}

/** Prefill from AI output: only values the source states. Never deadlines or required work. */
export function policyPrefillFromDraft(draft: {
  sessions?: { date: string; time: string }[]; startDate?: string; sessionTimes?: string[];
  missing?: string[]; timezoneStated?: boolean;
}, courseTimeZone: string): Partial<PolicyFields> {
  const prefill: Partial<PolicyFields> = {};
  const missing = new Set(draft.missing ?? []);
  const sessions = (draft.sessions ?? []).filter((session) => session.date && session.time);
  if (sessions.length > 0 && !missing.has("sessions")) {
    prefill.courseType = sessions.length === 1 ? "single_event" : "cohort";
    const dates = sessions.map((session) => session.date).sort();
    prefill.schedule = sessions.length === 1
      ? `${dates[0]} at ${sessions[0].time}`
      : `${sessions.length} sessions from ${dates[0]} to ${dates[dates.length - 1]}`;
  }
  if (draft.timezoneStated) prefill.timeZone = courseTimeZone;
  return prefill;
}
