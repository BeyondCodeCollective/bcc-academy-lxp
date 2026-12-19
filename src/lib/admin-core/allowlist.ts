// Adding people to a course's signup allowlist, for the Slack agent. Same table,
// same program boundary and same row shape as Admin → Allowlist
// (replaceAllowedEmails), but additive: the admin screen replaces a whole list,
// a chat message only ever adds. No invite email is sent; the person is let in
// the next time they sign up, exactly like a pasted list.

import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { assertTrackInActorProgram, type AdminActor } from "@/app/dashboard/admin/actions-shared";

type Svc = ReturnType<typeof createServiceClient>;
type Actor = AdminActor & { svc: Svc; userId: string };

/** Which of these emails are already on the course's allowlist (lowercased, sorted). */
export async function readAllowlistMatches(svc: Svc, trackSlug: string, emails: string[]): Promise<string[]> {
  if (emails.length === 0) return [];
  const { data, error } = await svc
    .from("allowed_signup_emails")
    .select("email")
    .eq("track_slug", trackSlug)
    .in("email", emails);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { email: string }[]).map((r) => r.email.toLowerCase()).sort();
}

export async function addAllowedEmailsCore(
  actor: Actor,
  trackSlug: string,
  emails: string[],
): Promise<{ added: string[]; alreadyThere: string[] }> {
  const { svc, userId } = actor;
  await assertTrackInActorProgram(actor, svc, trackSlug);
  const wanted = [...new Set(emails.map((e) => e.trim().toLowerCase()))];
  const alreadyThere = await readAllowlistMatches(svc, trackSlug, wanted);
  const added = wanted.filter((e) => !alreadyThere.includes(e));
  if (added.length > 0) {
    const { error } = await svc
      .from("allowed_signup_emails")
      .insert(added.map((email) => ({ email, track_slug: trackSlug, added_by: userId })));
    if (error) throw new Error(error.message);
  }
  revalidatePath("/dashboard/admin/allowlist");
  return { added, alreadyThere };
}

/**
 * Takes back exactly the emails a chat action added (Ask LXP "Undo"). Same
 * program boundary as the add. Never touches an email the caller did not name,
 * and does not touch enrollments.
 */
export async function removeAllowedEmailsCore(actor: Actor, trackSlug: string, emails: string[]): Promise<{ removed: number }> {
  const { svc } = actor;
  await assertTrackInActorProgram(actor, svc, trackSlug);
  const wanted = [...new Set(emails.map((e) => e.trim().toLowerCase()))];
  if (wanted.length === 0) return { removed: 0 };
  const { data, error } = await svc
    .from("allowed_signup_emails")
    .delete()
    .eq("track_slug", trackSlug)
    .in("email", wanted)
    .select("email");
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/admin/allowlist");
  return { removed: (data ?? []).length };
}
