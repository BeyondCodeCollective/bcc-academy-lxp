"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { requireLibrary } from "@/lib/library/access";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mark a video watched or not for the signed-in learner. RLS keeps the row theirs. */
export async function setWatched(formData: FormData): Promise<void> {
  await requireLibrary();
  const videoId = String(formData.get("videoId") ?? "");
  const watched = formData.get("watched") === "true";
  if (!UUID_RE.test(videoId)) return;
  const ctx = await getSessionContext();
  if (!ctx) return;
  const supabase = await createClient();
  const { error } = await supabase
    .from("library_progress")
    .upsert({ student_id: ctx.userId, video_id: videoId, watched, last_opened_at: new Date().toISOString() }, { onConflict: "student_id,video_id" });
  if (error) console.error("library setWatched failed", error.message);
  revalidatePath("/library", "layout");
}
