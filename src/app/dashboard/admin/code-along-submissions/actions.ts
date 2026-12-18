"use server";

import { revalidatePath } from "next/cache";
import { requireManager } from "@/app/dashboard/admin/actions-shared";

const STATUSES = ["new", "reviewed", "featured"] as const;

/** Move a submission between new, reviewed and featured. Admins only. */
export async function setSubmissionStatusAction(id: string, status: string): Promise<{ success: boolean; error?: string }> {
  const actor = await requireManager();
  if (!(STATUSES as readonly string[]).includes(status)) return { success: false, error: "Unknown status." };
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
  revalidatePath("/dashboard/admin/code-along-submissions");
  revalidatePath(`/dashboard/admin/code-along-submissions/${id}`);
  return { success: true };
}
