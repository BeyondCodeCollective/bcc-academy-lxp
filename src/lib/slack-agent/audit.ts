// Every confirmed change is written to admin_access_log, the same table the admin
// uses for its audit trail, with the Slack user and the before and after.
// Awaited (unlike the admin's fire-and-forget helper) so a failure is reported.

import type { SlackActor } from "./types";

export async function logSlackChange(
  actor: SlackActor,
  entry: {
    programId: string | null;
    resource: string;
    kind: string;
    slackUserId: string;
    before: unknown;
    after: unknown;
  },
): Promise<boolean> {
  const { error } = await actor.svc.from("admin_access_log").insert({
    actor_user_id: actor.userId,
    program_id: entry.programId,
    action: "slack_change",
    resource: entry.resource,
    row_count: null,
    metadata: {
      via: "slack",
      kind: entry.kind,
      slack_user_id: entry.slackUserId,
      actor_email: actor.email,
      before: entry.before,
      after: entry.after,
    },
  });
  if (error) {
    console.error("[slack-agent] audit insert failed:", { code: error.code, message: error.message });
    return false;
  }
  return true;
}
