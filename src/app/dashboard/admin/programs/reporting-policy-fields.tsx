"use client";

import { Field, fieldInput } from "@/components/ui";
import type { PolicyFormInput } from "./policy-actions";

export const EMPTY_POLICY_FORM: PolicyFormInput = {
  courseType: "", schedule: "", timeZone: "", requirementMode: "", assignments: [],
  attendanceThreshold: "80", approverName: "", briefUrl: "",
};

export function policyFormIsBlank(value: PolicyFormInput): boolean {
  return !value.courseType && !value.schedule.trim() && !value.timeZone.trim() && !value.requirementMode &&
    value.assignments.length === 0 && !value.approverName.trim() && !value.briefUrl.trim();
}

/** Shared by New Course and the course edit page. Controlled; the parent owns the buttons. */
export function ReportingPolicyFields({
  value, onChange, showApproval,
}: {
  value: PolicyFormInput;
  onChange: (next: PolicyFormInput) => void;
  /** Approver and brief are asked for on the edit page, where a policy gets signed off. */
  showApproval: boolean;
}) {
  const set = <K extends keyof PolicyFormInput>(key: K, next: PolicyFormInput[K]) => onChange({ ...value, [key]: next });
  const setRow = (index: number, patch: Partial<PolicyFormInput["assignments"][number]>) =>
    set("assignments", value.assignments.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const needsRequirements = value.courseType !== "single_event";

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-sm font-semibold text-ink">Reporting policy</h2>
        <p className="mt-1 text-xs text-ink-faint">
          What the dashboard measures for this course. Leave anything blank to fill in later; until a policy is signed off the dashboard shows Not evaluated.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Format">
          <select id="policyCourseType" value={value.courseType} onChange={(e) => set("courseType", e.target.value as PolicyFormInput["courseType"])} className={fieldInput}>
            <option value="">Not set</option>
            <option value="cohort">Cohort</option>
            <option value="self_paced">Self-paced</option>
            <option value="single_event">Single event</option>
          </select>
        </Field>
        <Field label="Zone" hint="for example America/New_York">
          <input id="policyTimeZone" type="text" value={value.timeZone} onChange={(e) => set("timeZone", e.target.value)} className={fieldInput} />
        </Field>
      </div>

      <Field label="Meets">
        <input id="policySchedule" type="text" placeholder="e.g. Tuesdays and Thursdays, 6 pm" value={value.schedule} onChange={(e) => set("schedule", e.target.value)} className={fieldInput} />
      </Field>

      {needsRequirements && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Requirements">
              <select id="policyMode" value={value.requirementMode} onChange={(e) => set("requirementMode", e.target.value as PolicyFormInput["requirementMode"])} className={fieldInput}>
                <option value="">Not set</option>
                <option value="attendance_only">Presence only</option>
                <option value="attendance_and_work">Work as well</option>
              </select>
            </Field>
            <Field label="Minimum percent" hint="late work counts for 14 days">
              <input id="policyThreshold" type="number" min={1} max={100} value={value.attendanceThreshold} onChange={(e) => set("attendanceThreshold", e.target.value)} className={fieldInput} />
            </Field>
          </div>

          {value.requirementMode === "attendance_and_work" && (
            <div className="space-y-3">
              {value.assignments.map((row, index) => (
                <div key={index} className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_6rem_12rem_auto] sm:items-end">
                  <Field label="Required item">
                    <input type="text" value={row.label} onChange={(e) => setRow(index, { label: e.target.value })} className={fieldInput} />
                  </Field>
                  <Field label="Unit number">
                    <input type="number" min={1} value={row.week} onChange={(e) => setRow(index, { week: e.target.value })} className={fieldInput} />
                  </Field>
                  <Field label="Due" hint="in the zone above">
                    <input type="datetime-local" value={row.dueLocal} onChange={(e) => setRow(index, { dueLocal: e.target.value })} className={fieldInput} />
                  </Field>
                  <button type="button" onClick={() => set("assignments", value.assignments.filter((_, i) => i !== index))}
                    className="pb-2 text-sm text-ink-faint hover:text-ink" aria-label={`Remove item ${index + 1}`}>Remove</button>
                </div>
              ))}
              <button type="button" onClick={() => set("assignments", [...value.assignments, { label: "", week: "", dueLocal: "" }])}
                className="text-sm font-medium text-primary hover:underline">Add an item</button>
            </div>
          )}
        </>
      )}

      {showApproval && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Approver name">
            <input id="policyApprover" type="text" value={value.approverName} onChange={(e) => set("approverName", e.target.value)} className={fieldInput} />
          </Field>
          <Field label="Brief link" hint="https address of the program brief">
            <input id="policyBrief" type="url" value={value.briefUrl} onChange={(e) => set("briefUrl", e.target.value)} className={fieldInput} />
          </Field>
        </div>
      )}
    </div>
  );
}
