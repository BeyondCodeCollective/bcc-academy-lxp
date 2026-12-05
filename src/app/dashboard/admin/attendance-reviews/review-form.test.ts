import { beforeEach, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";
const h = vi.hoisted(() => ({ states: [] as unknown[], index: 0, read: vi.fn(), submit: vi.fn(), approve: vi.fn() }));
vi.mock("react", async original => ({ ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = h.index++;
    if (!(index in h.states)) h.states[index] = initial;
    return [h.states[index], (value: unknown) => { h.states[index] = value; }];
  },
}));
vi.mock("../mvp/attendance-actions", () => ({ readMvpAttendanceReviewWorkflowAction: h.read,
  submitMvpAttendanceReviewAction: h.submit, saveMvpAttendanceReviewAction: h.approve }));
import { AttendanceReviewForm } from "./review-form";
const scope = { programId: "program", learnerId: "learner", courseSlug: "course", weekNumber: 1, sessionNumber: 1 };
const data = { revision: 0, submissions: [], history: [] };
function nodes(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const element = node as ReactElement<Record<string, unknown>>;
  return [element, ...nodes(element.props.children as ReactNode)];
}
function render() { h.index = 0; return nodes(AttendanceReviewForm({ initialScope: scope })); }
async function flush() { await vi.dynamicImportSettled(); for (let n = 0; n < 12; n++) await Promise.resolve(); }
async function load() {
  (render().find(n => n.type === "form")!.props.onSubmit as (e: unknown) => void)({ preventDefault() {} });
  await flush();
}
beforeEach(() => { vi.clearAllMocks(); h.states = []; h.index = 0; h.read.mockResolvedValue(data); });
it("loads current revision, submits pending evidence only, and preserves failed input", async () => {
  await load();
  let tree = render();
  const reason = tree.filter(n => n.type === "textarea")[1];
  (reason.props.onChange as (e: unknown) => void)({ target: { value: "Signed instructor sheet" } });
  h.submit.mockRejectedValueOnce(new Error("Unavailable"));
  (render().filter(n => n.type === "form")[1].props.onSubmit as (e: unknown) => void)({ preventDefault() {} });
  await flush();
  tree = render();
  expect(tree.some(n => n.props.role === "alert" && n.props.children === "Unavailable")).toBe(true);
  expect(tree.filter(n => n.type === "textarea")[1].props.value).toBe("Signed instructor sheet");
  expect(h.approve).not.toHaveBeenCalled();
  expect(h.submit).toHaveBeenCalledWith({ ...scope, expectedRevision: 0, eligibility: "unknown", eligibilityBasis: null, outcome: "unknown", reason: "Signed instructor sheet" });
});
it("shows owner sign-off only for a current approvable submission and refreshes afterward", async () => {
  const item = { id: "submission", submittedAt: "today", submittedBy: "teacher", finalized: false, canFinalize: true,
    decision: { expectedRevision: 0, eligibility: "eligible", outcome: "present", reason: "sheet" } };
  h.read.mockResolvedValue({ ...data, submissions: [item] });
  await load();
  h.read.mockResolvedValue({ ...data, revision: 1, submissions: [{ ...item, finalized: true, canFinalize: false }] });
  (render().find(n => n.type === "button" && n.props.children === "Sign off on this evidence")!.props.onClick as () => void)();
  await flush();
  expect(h.approve).toHaveBeenCalledWith({ ...scope, submissionId: "submission" });
  expect(render().some(n => n.props.children === "Sign off on this evidence")).toBe(false);
});
it("clears loaded evidence and draft when the session changes", async () => {
  await load();
  (render().filter(n => n.type === "textarea")[1].props.onChange as (e: unknown) => void)({ target: { value: "Old session evidence" } });
  (render().find(n => n.type === "input")!.props.onChange as (e: unknown) => void)({ target: { value: "2" } });
  expect(render().filter(n => n.type === "textarea")).toHaveLength(0);
  await load();
  expect(render().filter(n => n.type === "textarea")[1].props.value).toBe("");
});
it("never presents a failed load as an empty review history", async () => {
  h.read.mockRejectedValue(new Error("Review service unavailable"));
  await load();
  expect(render().some(n => n.props.role === "alert")).toBe(true);
  expect(render().some(n => n.props.children === "No reviews recorded yet.")).toBe(false);
});
