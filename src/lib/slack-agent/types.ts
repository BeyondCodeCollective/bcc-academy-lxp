import type { createServiceClient } from "@/lib/supabase/server";
import type { AdminActor } from "@/app/dashboard/admin/actions-shared";

export type Svc = ReturnType<typeof createServiceClient>;

/** The signed-in LXP person behind a Slack user, shaped like the admin's actor. */
export type SlackActor = AdminActor & { svc: Svc; userId: string; email: string };

export const ACTION_KINDS = [
  "session_schedule",
  "announcement",
  "allowlist_add",
  "landing_copy",
  "cloud_task",
  "course_field",
  "course_visibility",
  "course_create",
  "event_create",
  "event_status",
  "enrollment",
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export const ASK_TOPICS = ["board", "prs", "deploy", "health", "overview"] as const;
export type AskTopic = (typeof ASK_TOPICS)[number];

export const READ_KINDS = [
  "course_enrollments",
  "course_allowlist",
  "course_next_session",
  "course_not_started",
  "event_summary",
  "event_attendees",
  "event_waitlist",
  "session_attended",
  "session_missed",
  "learner_lookup",
  "health",
  "help",
] as const;
export type ReadKind = (typeof READ_KINDS)[number];

/** What the model extracts from a message. Names and text only, never slugs or ids. */
export type Intent = {
  action: ActionKind | "ask" | "capture" | "read" | "unsupported";
  course: string | null;
  week: number | null;
  date: string | null;
  time: string | null;
  message: string | null;
  emails: string[] | null;
  landingPage: string | null;
  field: string | null;
  value: string | null;
  /** `ask` only: which live source the question is about. */
  topic?: AskTopic | null;
  /** `read` only: which read-only check, plus the event or person it is about. */
  read?: ReadKind | null;
  event?: string | null;
  person?: string | null;
  /** `course_create` and `event_create`: what the person described, as said. */
  program?: string | null;
  description?: string | null;
  professor?: string | null;
  sessionDates?: string[] | null;
  endTime?: string | null;
  timezone?: string | null;
  location?: string | null;
  joinUrl?: string | null;
  format?: "virtual" | "in_person" | "hybrid" | null;
  capacity?: number | null;
  coverUrl?: string | null;
  /** `event_create`: true only when the person said to open registration now. */
  openNow?: boolean | null;
  /** `enrollment`: what to do, the target course (course = where they are now for a move) and optional cohort. */
  op?: "enroll" | "unenroll" | "move" | "cohort" | null;
  toCourse?: string | null;
  cohort?: string | null;
  /** `capture` only: the work item, in the person's words. */
  title?: string | null;
  /** Set when the model needs something it was not told. */
  clarification: string | null;
};

export type CardRow = { label: string; current: string; next: string };

/** Everything the confirm card shows plus what the Confirm click needs. */
export type Proposal = {
  kind: ActionKind;
  /** Resolved target (ids and slugs), JSON-safe. */
  target: Record<string, unknown>;
  /** What will be written, JSON-safe. */
  proposed: Record<string, unknown>;
  /** The current value the card displayed, for the stale check. */
  before: unknown;
  title: string;
  rows: CardRow[];
  note?: string;
};

export type Prepared = { ok: true; proposal: Proposal } | { ok: false; ask: string };

export type ExecuteResult =
  | {
      ok: true;
      summary: string;
      programId: string | null;
      before: unknown;
      after: unknown;
      /** Rows written, for the audit log. */
      rowCount: number;
    }
  /** notWritten: the action refused before writing anything (safe to say so). */
  | { ok: false; error: string; notWritten?: boolean };

export type ActionDef = {
  kind: ActionKind;
  /** Same capability the matching admin screen requires. */
  capability: "access_admin_panel" | "manage_students";
  prepare(actor: SlackActor, intent: Intent, today: string): Promise<Prepared>;
  /** Re-read the live value at the proposal's target. Compared with `before`. */
  readCurrent(actor: SlackActor, target: Record<string, unknown>, proposed: Record<string, unknown>): Promise<unknown>;
  /** Plain-text rendering of a live value, to show the new state after a stale refusal. */
  describeValue(current: unknown): string;
  /** Table and target for the audit row, known before execute runs. */
  resourceFor(target: Record<string, unknown>): string;
  execute(actor: SlackActor, target: Record<string, unknown>, proposed: Record<string, unknown>): Promise<ExecuteResult>;
};
