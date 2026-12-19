"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireManager } from "@/app/dashboard/admin/actions-shared";
import { sendCodeAlongEmail } from "@/lib/email";
import { firstNameOf, reviewEmailKind } from "@/lib/code-along/notify";

const STATUSES = ["new", "reviewed", "featured"] as const;

/** Move a submission between new, reviewed and featured. Admins only. */
export async function setSubmissionStatusAction(id: string, status: string): Promise<{ success: boolean; error?: string }> {
  const actor = await requireManager();
  if (!(STATUSES as readonly string[]).includes(status)) return { success: false, error: "Unknown status." };
  const { data: before } = await actor.svc
    .from("code_along_submissions")
    .select("status, name, email, under_18, guardian_email, app_name, consent_feature")
    .eq("id", id)
    .maybeSingle();
  const { data, error } = await actor.svc
    .from("code_along_submissions")
    .update({ status, reviewed_at: status === "new" ? null : new Date().toISOString(), reviewed_by: status === "new" ? null : actor.userId })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error || !data) {
    if (error) console.error("[setSubmissionStatusAction] failed:", error.message);
    return { success: false, error: "Could not update the status." };
  }
  // Tell the learner (and a parent or guardian for featured, under 18) when the status moves up.
  // After the response, and only on a real change, so a click never waits on email.
  const kind = before ? reviewEmailKind(before.status, status, before.consent_feature === true) : null;
  if (before && kind) {
    const info = { firstName: firstNameOf(before.name), appName: before.app_name };
    after(async () => {
      await Promise.all([
        sendCodeAlongEmail(before.email, kind, info),
        kind === "featured" && before.under_18 && before.guardian_email ? sendCodeAlongEmail(before.guardian_email, "featured-guardian", info) : null,
      ]);
    });
  }
  revalidatePath("/dashboard/admin/code-along-submissions");
  revalidatePath(`/dashboard/admin/code-along-submissions/${id}`);
  return { success: true };
}
