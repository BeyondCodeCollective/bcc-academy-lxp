import { ACTIONS } from "@/lib/slack-agent/actions";
import type { ActionKind } from "@/lib/slack-agent/types";
import type { UndoSpec, WebActionDef, WebKind } from "./types";

// Five of the actions are the ones the Slack agent already runs: same readers,
// same writers, same stale checks. Here they only gain the inverse that Undo needs.

type Obj = Record<string, unknown>;
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;

const wrap = (kind: ActionKind, undo: WebActionDef["undo"]): WebActionDef => {
  const a = ACTIONS[kind];
  return {
    kind: kind as WebKind,
    capability: a.capability,
    readCurrent: a.readCurrent,
    describeValue: a.describeValue,
    resourceFor: a.resourceFor,
    execute: a.execute,
    undo,
  };
};

const sessionSchedule = wrap("session_schedule", (t, p, _res, cardBefore) => {
  const before = (cardBefore ?? {}) as { date?: string | null; time?: string | null };
  const back: Obj = {};
  if (isStr(p.date) && isStr(before.date)) back.date = before.date;
  if (isStr(p.time) && isStr(before.time)) back.time = before.time;
  // A field that had no value before cannot be set back to "nothing" here.
  return Object.keys(back).length ? { kind: "session_schedule", target: t, proposed: back } : null;
});

const courseField = wrap("course_field", (t, _p, _res, before) =>
  isStr(before) ? { kind: "course_field", target: t, proposed: { value: before } } : null,
);

const courseVisibility = wrap("course_visibility", (t, p) => ({
  kind: "course_visibility",
  target: t,
  proposed: { value: p.value === "hide" ? "show" : "hide" },
}));

const eventStatus = wrap("event_status", (t, _p, _res, before) =>
  isStr(before) ? { kind: "event_status", target: t, proposed: { status: before } } : null,
);

// Only the two single-person changes the bulk tool does not cover: move and cohort.
const enrollment = wrap("enrollment", (t, p, _res, before): UndoSpec | null => {
  if (p.op === "move") return { kind: "enrollment", target: { ...t, from: t.to, to: t.from }, proposed: { op: "move" } };
  if (p.op === "cohort") {
    return isStr(before) ? { kind: "enrollment", target: { ...t, cohortId: before, cohortName: "their previous cohort" }, proposed: { op: "cohort" } } : null;
  }
  return null;
});

export const SLACK_DEFS: Partial<Record<WebKind, WebActionDef>> = {
  session_schedule: sessionSchedule,
  course_field: courseField,
  course_visibility: courseVisibility,
  event_status: eventStatus,
  enrollment,
};
