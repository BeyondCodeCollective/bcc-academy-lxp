"use client";

import { useState } from "react";
import type { readMvpAttendanceReviewWorkflowAction } from "../mvp/attendance-actions";
import type { MvpReviewScope, MvpReviewDecision } from "@/lib/mvp/attendance-finalization";

type Workflow = Awaited<ReturnType<typeof readMvpAttendanceReviewWorkflowAction>>;
export function AttendanceReviewForm({ initialScope, options }: { initialScope?: Partial<MvpReviewScope>;
  options?: { programId: string; courseSlug: string; learnerId: string; label: string }[] }) {
  const [scope, setScope] = useState({ programId: initialScope?.programId ?? "", learnerId: initialScope?.learnerId ?? "",
    courseSlug: initialScope?.courseSlug ?? "", weekNumber: initialScope?.weekNumber ?? 1, sessionNumber: initialScope?.sessionNumber ?? 1 });
  const [loaded, setLoaded] = useState<{ scope: MvpReviewScope; data: Workflow } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [eligibility, setEligibility] = useState<MvpReviewDecision["eligibility"]>("unknown");
  const [outcome, setOutcome] = useState<MvpReviewDecision["outcome"]>("unknown");
  const [basis, setBasis] = useState("");
  const [reason, setReason] = useState("");
  function changeScope(next: typeof scope) {
    setLoaded(null); setScope(next); setEligibility("unknown"); setOutcome("unknown");
    setBasis(""); setReason(""); setMessage(""); setError("");
  }
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(""); setMessage("");
    try { await action(); } catch (err) { setError(err instanceof Error ? err.message : "Unable to save review."); }
    finally { setBusy(false); }
  }
  async function reload(target: MvpReviewScope) {
    const { readMvpAttendanceReviewWorkflowAction } = await import("../mvp/attendance-actions");
    const data = await readMvpAttendanceReviewWorkflowAction(target);
    setLoaded({ scope: target, data });
  }
  return <div className="space-y-4">
    <form onSubmit={event => { event.preventDefault(); void run(async () => { setLoaded(null); await reload(scope); }); }}>
      <fieldset disabled={busy || options?.length === 0} className="space-y-2">
        <legend className="font-semibold">Select learner and session</legend>
        {options && <label className="block">Learner and course <select required value={JSON.stringify([scope.programId, scope.courseSlug, scope.learnerId])}
          onChange={e => { const [programId, courseSlug, learnerId] = JSON.parse(e.target.value) as string[];
            changeScope({ ...scope, programId, courseSlug, learnerId }); }}>
          <option value={JSON.stringify(["", "", ""])}>Select a learner and course</option>
          {options.map(item => <option key={JSON.stringify([item.programId, item.courseSlug, item.learnerId])}
            value={JSON.stringify([item.programId, item.courseSlug, item.learnerId])}>{item.label}</option>)}
        </select></label>}
        {options?.length === 0 && <p>No authorized enrollments are available for review.</p>}
        {(["weekNumber", "sessionNumber"] as const).map(key => <label className="block" key={key}>
          {key === "weekNumber" ? "Week / unit number" : "Session number"}
          <input className="ml-2 rounded border p-2" type="number" required min={key === "weekNumber" ? 0 : 1} max={key === "sessionNumber" ? 3 : undefined} value={scope[key]}
            onChange={e => { changeScope({ ...scope, [key]: Number(e.target.value) }); }} />
        </label>)}
        <button className="rounded border px-4 py-2" type="submit">Load review</button>
      </fieldset>
    </form>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {loaded && <>
      <p>Current finalized revision: {loaded.data.revision}. Pending submissions do not change attendance totals.</p>
      <form onSubmit={event => { event.preventDefault(); void run(async () => {
        const { submitMvpAttendanceReviewAction } = await import("../mvp/attendance-actions");
        await submitMvpAttendanceReviewAction({ ...loaded.scope, expectedRevision: loaded.data.revision,
          eligibility, eligibilityBasis: basis || null, outcome, reason });
        setMessage("Evidence submitted for program-owner sign-off.");
        await reload(loaded.scope);
      }); }}>
        <fieldset disabled={busy} className="space-y-2">
          <legend className="font-semibold">Instructor evidence</legend>
          <label className="block">Historical eligibility <select value={eligibility} onChange={e => { setEligibility(e.target.value as typeof eligibility); setOutcome("unknown"); }}>
            <option value="unknown">Unknown</option><option value="eligible">Eligible</option><option value="not_eligible">Not eligible</option>
          </select></label>
          <label className="block">Eligibility evidence reference <textarea className="block w-full rounded border p-2" maxLength={2000} required={eligibility !== "unknown"} value={basis} onChange={e => setBasis(e.target.value)} /></label>
          <label className="block">Outcome <select value={outcome} onChange={e => setOutcome(e.target.value as typeof outcome)} disabled={eligibility !== "eligible"}>
            <option value="unknown">Unknown</option><option value="present">Present</option><option value="absent">Absent</option><option value="excused">Excused</option>
          </select></label>
          <label className="block">Attendance evidence and reason <textarea className="block w-full rounded border p-2" required maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} /></label>
          <button className="rounded border px-4 py-2" type="submit">Submit evidence</button>
        </fieldset>
      </form>
      <section className="space-y-3"><h2 className="font-semibold">Submitted evidence</h2>
        {!loaded.data.submissions.length && <p>No evidence submitted yet.</p>}
        {loaded.data.submissions.map(item => <article className="rounded border p-3" key={item.id}>
          <p>{item.finalized ? "Finalized" : item.decision.expectedRevision !== loaded.data.revision ? "Outdated — submit fresh evidence" : "Awaiting sign-off"} · {item.submittedAt}</p>
          <p>Submitted by: {item.submittedBy}</p>
          <p>Eligibility: {item.decision.eligibility} · Outcome: {item.decision.outcome}</p>
          <p>{item.decision.eligibilityBasis}</p><p>{item.decision.reason}</p>
          {item.canFinalize && item.decision.expectedRevision === loaded.data.revision && <button disabled={busy} className="rounded border px-4 py-2" onClick={() => void run(async () => {
            const { saveMvpAttendanceReviewAction } = await import("../mvp/attendance-actions");
            await saveMvpAttendanceReviewAction({ ...loaded.scope, submissionId: item.id });
            setMessage("Program-owner sign-off saved. Refresh the dashboard to load updated results.");
            await reload(loaded.scope);
          })}>Sign off on this evidence</button>}
        </article>)}
      </section>
      <section><h2 className="font-semibold">Finalized history</h2>
        {!loaded.data.history.length && <p>No reviews recorded yet.</p>}
        {loaded.data.history.map(item => <p key={item.revision}>Revision {item.revision}: {item.outcome} · {item.reason} · {item.recordedAt} · Signed by {item.recordedBy}</p>)}
      </section>
    </>}
  </div>;
}
