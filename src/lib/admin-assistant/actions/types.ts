import type { ExecuteResult, SlackActor, Intent } from "@/lib/slack-agent/types";

// Ask LXP actions. The model only proposes; a person confirms on a card; the
// confirm route runs the change through the same cores the admin screens use.

export type { ExecuteResult, SlackActor as WebActor, Intent };

export const WEB_KINDS = [
  "session_schedule",
  "course_field",
  "course_visibility",
  "event_status",
  "enrollment",
  "bulk_enrollment",
  "allowlist_add",
  "allowlist_remove",
  "certificate_issue",
  "certificate_email",
  "certificate_revoke",
  "name_fix",
  "login_invite",
] as const;
export type WebKind = (typeof WEB_KINDS)[number];

export type CardRow = { label: string; current: string; next: string };

/** What the model-path tools hand back: a stored proposal, ready to show. */
export type Proposal = {
  kind: WebKind;
  title: string;
  target: Record<string, unknown>;
  proposed: Record<string, unknown>;
  /** The live value the card displayed, hashed for the stale check. */
  before: unknown;
  rows: CardRow[];
  note?: string;
  /** Rows the change touches. Over BULK_LIMIT needs a second confirm. */
  rowCount: number;
  /** A short list of who is affected, for the card (first names or emails). */
  people?: string[];
  /** Cannot be taken back (an email went out). The card says so. */
  irreversible?: boolean;
  programId: string | null;
};

export type Prepared = { ok: true; proposal: Proposal } | { ok: false; ask: string };

export type UndoSpec = { kind: WebKind; target: Record<string, unknown>; proposed: Record<string, unknown> };

export type WebActionDef = {
  kind: WebKind;
  /** Same capability the matching admin screen requires. */
  capability: "access_admin_panel" | "manage_students";
  readCurrent(actor: SlackActor, target: Record<string, unknown>, proposed: Record<string, unknown>): Promise<unknown>;
  describeValue(current: unknown): string;
  resourceFor(target: Record<string, unknown>): string;
  execute(actor: SlackActor, target: Record<string, unknown>, proposed: Record<string, unknown>): Promise<ExecuteResult>;
  /** The inverse of a finished change, or null when it cannot be taken back. */
  undo(target: Record<string, unknown>, proposed: Record<string, unknown>, res: Extract<ExecuteResult, { ok: true }>, cardBefore: unknown): UndoSpec | null;
};

export const BULK_LIMIT = 25;
export const MAX_BULK_ROWS = 200;
/** How long a card stays confirmable. */
export const PROPOSAL_TTL_MS = 15 * 60 * 1000;
/** How long Undo stays available. */
export const UNDO_WINDOW_MS = 24 * 60 * 60 * 1000;
/** A confirm that has been "running" longer than this is treated as failed, outcome unknown. */
export const RUNNING_STALE_MS = 5 * 60 * 1000;
/** The second click of a two-step confirm only counts this long after the first. */
export const SECOND_CONFIRM_WINDOW_MS = 5 * 60 * 1000;
