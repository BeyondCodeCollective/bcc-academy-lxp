"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { requireLibrary } from "@/lib/library/access";
import { allChecked, cleanChecklist, normalizeChecked } from "@/lib/library/steps";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mark a video watched or not for the signed-in learner. RLS keeps the row theirs. */
export async function setWatched(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  await requireLibrary();
  const videoId = String(formData.get("videoId") ?? "");
  const watched = formData.get("watched") === "true";
  if (!UUID_RE.test(videoId)) return { ok: false, error: "Could not save. Try again." };
  const ctx = await getSessionContext();
  if (!ctx) return { ok: false, error: "Sign in to save your progress." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("library_progress")
    .upsert({ student_id: ctx.userId, video_id: videoId, watched, last_opened_at: new Date().toISOString() }, { onConflict: "student_id,video_id" });
  if (error) {
    console.error("library setWatched failed", error.message);
    return { ok: false, error: "Could not save. Try again." };
  }
  revalidatePath("/library", "layout");
  return { ok: true };
}

export type StepResult = { ok: boolean; error?: string; videoDone?: boolean };

/** Save which checklist boxes are ticked on a step. Indexes are clamped to the real checklist. */
export async function setStepChecked(stepId: string, checked: number[]): Promise<StepResult> {
  await requireLibrary();
  if (!UUID_RE.test(stepId)) return { ok: false, error: "Unknown step." };
  const ctx = await getSessionContext();
  if (!ctx) return { ok: false, error: "Sign in to save your progress." };
  const supabase = await createClient();
  const { data: step } = await supabase.from("library_steps").select("checklist").eq("id", stepId).maybeSingle();
  if (!step) return { ok: false, error: "Unknown step." };
  // Only checked is sent, so an upsert on an existing row never flips done back to false.
  const { error } = await supabase
    .from("library_step_progress")
    .upsert({ student_id: ctx.userId, step_id: stepId, checked: normalizeChecked(checked, cleanChecklist(step.checklist).length), updated_at: new Date().toISOString() }, { onConflict: "student_id,step_id" });
  if (error) {
    console.error("library setStepChecked failed", error.message);
    return { ok: false, error: "Could not save. Try again." };
  }
  return { ok: true };
}

/**
 * Mark a step done. The server re-checks the saved ticks, so Next cannot be forced from the
 * browser. When the last step of the video is done, the video is marked watched too.
 */
export async function completeStep(stepId: string): Promise<StepResult> {
  await requireLibrary();
  if (!UUID_RE.test(stepId)) return { ok: false, error: "Unknown step." };
  const ctx = await getSessionContext();
  if (!ctx) return { ok: false, error: "Sign in to save your progress." };
  const supabase = await createClient();
  const { data: step } = await supabase.from("library_steps").select("video_id, checklist").eq("id", stepId).maybeSingle();
  if (!step) return { ok: false, error: "Unknown step." };
  const length = cleanChecklist(step.checklist).length;
  const { data: saved } = await supabase.from("library_step_progress").select("checked").eq("student_id", ctx.userId).eq("step_id", stepId).maybeSingle();
  const checked = normalizeChecked(saved?.checked, length);
  if (!allChecked(length, checked)) return { ok: false, error: "Tick every box first." };
  const { error } = await supabase
    .from("library_step_progress")
    .upsert({ student_id: ctx.userId, step_id: stepId, checked, done: true, updated_at: new Date().toISOString() }, { onConflict: "student_id,step_id" });
  if (error) {
    console.error("library completeStep failed", error.message);
    return { ok: false, error: "Could not save. Try again." };
  }
  const { data: all } = await supabase.from("library_steps").select("id").eq("video_id", step.video_id);
  const ids = (all ?? []).map((r) => r.id);
  const { data: done } = await supabase.from("library_step_progress").select("step_id").eq("student_id", ctx.userId).eq("done", true).in("step_id", ids);
  const videoDone = ids.length > 0 && new Set((done ?? []).map((r) => r.step_id)).size === ids.length;
  if (videoDone) {
    await supabase.from("library_progress").upsert({ student_id: ctx.userId, video_id: step.video_id, watched: true, last_opened_at: new Date().toISOString() }, { onConflict: "student_id,video_id" });
    revalidatePath("/library", "layout");
  }
  return { ok: true, videoDone };
}
