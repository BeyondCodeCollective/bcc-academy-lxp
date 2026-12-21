"use client";

import { useState } from "react";
import { buttonClass } from "@/components/ui";
import { ReportingPolicyFields } from "../../reporting-policy-fields";
import {
  saveReportingPolicyAction, submitReportingPolicyAction, approveReportingPolicyAction,
  type PolicyFormInput, type PolicyResult,
} from "../../policy-actions";

export function ReportingPolicyPanel({
  programSlug, trackSlug, initial, statusLine,
}: {
  programSlug: string;
  trackSlug: string;
  initial: PolicyFormInput;
  statusLine: string;
}) {
  const [value, setValue] = useState(initial);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function run(action: typeof saveReportingPolicyAction, done: string) {
    setPending(true);
    setMessage(null);
    try {
      const res: PolicyResult = await action(programSlug, trackSlug, value);
      setMessage(res.success ? { ok: true, text: done } : { ok: false, text: res.error });
    } catch {
      setMessage({ ok: false, text: "Something went wrong. Please try again." });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-5">
      <ReportingPolicyFields value={value} onChange={setValue} showApproval />
      <p className="text-xs text-ink-faint">{statusLine}</p>
      {message && (
        <p className={`rounded-lg border px-4 py-3 text-sm ${message.ok ? "border-green-200 bg-green-50 text-green-700" : "border-red-200 bg-red-50 text-red-700"}`}>
          {message.text}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={pending} onClick={() => run(saveReportingPolicyAction, "✓ Kept")} className={buttonClass("secondary", "md")}>Keep</button>
        <button type="button" disabled={pending} onClick={() => run(submitReportingPolicyAction, "✓ Sent for review")} className={buttonClass("secondary", "md")}>Send for review</button>
        <button type="button" disabled={pending} onClick={() => run(approveReportingPolicyAction, "✓ Signed off")} className={buttonClass("primary", "md")}>Sign off</button>
      </div>
    </div>
  );
}
