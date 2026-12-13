// Every confirmed change is written to admin_access_log, the same table the admin
// uses for its audit trail. The row is inserted BEFORE the change runs (status
// "started"), which doubles as the atomic claim: a unique index on
// metadata->>claim_id means a second Confirm click for the same card cannot
// insert, so it cannot execute. After the change the row is finalized with the
// outcome. Awaited throughout (unlike the admin's fire-and-forget helper).

import type { SlackActor } from "./types";

export type ChangeStatus = "ok" | "failed" | "partial";

type Entry = {
  claimId: string;
  programId: string | null;
  kind: string;
  /** Filterable: `slack:<kind>:<table>:<target>`. */
  resource: string;
  slackUserId: string;
  before: unknown;
  /** Where the click came from. Defaults to "slack". */
  via?: "slack" | "web";
};

const meta = (actor: SlackActor, e: Entry, status: string, extra: Record<string, unknown> = {}) => ({
  via: e.via ?? "slack",
  claim_id: e.claimId,
  status,
  kind: e.kind,
  slack_user_id: e.slackUserId,
  actor_email: actor.email,
  before: e.before,
  ...extra,
});

/** Insert the "started" row. "duplicate" = another click already claimed this card. */
export async function claimChange(actor: SlackActor, e: Entry): Promise<"claimed" | "duplicate" | "error"> {
  const { error } = await actor.svc.from("admin_access_log").insert({
    actor_user_id: actor.userId,
    program_id: e.programId,
    action: "slack_change",
    resource: e.resource,
    row_count: null,
    metadata: meta(actor, e, "started"),
  });
  if (!error) return "claimed";
  if (error.code === "23505") return "duplicate";
  console.error("[slack-agent] audit claim failed:", { code: error.code, message: error.message });
  return "error";
}

/** Record the outcome on the claimed row. Returns false when the update failed. */
export async function finalizeChange(
  actor: SlackActor,
  e: Entry,
  outcome: { status: ChangeStatus; rowCount: number | null; after?: unknown; error?: string },
): Promise<boolean> {
  const { data, error } = await actor.svc
    .from("admin_access_log")
    .update({
      row_count: outcome.rowCount,
      metadata: meta(actor, e, outcome.status, {
        ...(outcome.after !== undefined ? { after: outcome.after } : {}),
        ...(outcome.error ? { error: outcome.error } : {}),
      }),
    })
    .eq("action", "slack_change")
    .eq("metadata->>claim_id", e.claimId)
    .select("id");
  if (error || !data || data.length === 0) {
    console.error("[slack-agent] audit finalize failed:", { code: error?.code, message: error?.message, rows: data?.length });
    return false;
  }
  return true;
}

/**
 * One row per read-only answer (action `slack_read`). No claim id and no unique
 * index: reads do not need an atomic claim. Awaited, and the caller withholds the
 * answer when this returns false, so nothing is shown that was not logged.
 */
export async function logRead(
  actor: SlackActor,
  e: { kind: string; resource: string; programId: string | null; rows: number; slackUserId: string },
): Promise<boolean> {
  const { error } = await actor.svc.from("admin_access_log").insert({
    actor_user_id: actor.userId,
    program_id: e.programId,
    action: "slack_read",
    resource: e.resource,
    row_count: e.rows,
    metadata: { via: "slack", kind: e.kind, slack_user_id: e.slackUserId, actor_email: actor.email },
  });
  if (error) console.error("[slack-agent] read audit failed:", { code: error.code, message: error.message });
  return !error;
}
