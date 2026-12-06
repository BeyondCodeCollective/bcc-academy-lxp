// Who may use the agent. Slack user -> verified workspace email -> LXP account,
// then the same checks the admin uses. v1 lets only master emails through; the
// per-action capability map below is what a later "program admins too" switch
// reuses, because the shared cores already enforce each program boundary.

import { createServiceClient } from "@/lib/supabase/server";
import { isMasterEmail } from "@/lib/auth/admins";
import { hasCapability } from "@/lib/roles";
import { getProgramGrants } from "@/lib/auth/program-access";
import { slackCall } from "@/lib/slack";
import { ACTIONS } from "./actions";
import type { ActionKind, SlackActor } from "./types";

/** Flip to true to let admins and instructors through for the actions their
 *  role already allows in the admin. Off in v1 (master only). */
export const ALLOW_NON_MASTER = false;

export type ActorResult =
  | { ok: true; actor: SlackActor }
  | { ok: false; reply: string };

export const REFUSAL =
  "Sorry, I can only make changes for the BCC Academy owners for now. You can still do this in the admin, or ask an admin.";

/** ilike is a pattern match: escape %, _ and \\ so the email matches only itself (case-insensitively). */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");

export async function resolveSlackActor(slackUserId: string): Promise<ActorResult> {
  const info = await slackCall("users.info", { query: { user: slackUserId } });
  const email = info?.ok ? info.user?.profile?.email?.toLowerCase() : null;
  if (!info?.ok || info.user?.is_bot || !email) return { ok: false, reply: REFUSAL };
  if (!ALLOW_NON_MASTER && !isMasterEmail(email)) return { ok: false, reply: REFUSAL };

  const svc = createServiceClient();
  const { data: student } = await svc
    .from("students")
    .select("id, role, program_id, email")
    .ilike("email", escapeLike(email))
    .maybeSingle<{ id: string; role: string; program_id: string | null; email: string }>();
  if (!student) {
    return { ok: false, reply: "I couldn't find an LXP account for your Slack email, so I can't act for you." };
  }
  const grants = await getProgramGrants(student.id);
  return {
    ok: true,
    actor: {
      svc,
      userId: student.id,
      email,
      role: student.role,
      programId: student.program_id,
      isMaster: isMasterEmail(email),
      grants,
    },
  };
}

/** Same ladder the admin uses: the master passes everything, others need the capability. */
export function mayRun(actor: SlackActor, kind: ActionKind): boolean {
  if (actor.isMaster) return true;
  return ALLOW_NON_MASTER && hasCapability(actor.role, ACTIONS[kind].capability);
}
