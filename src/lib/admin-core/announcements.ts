// Posting an announcement, shared by Admin → Announcements and the Slack agent.
// By default it ALSO emails enrolled learners (who have not opted out) and
// pushes to the course, exactly as the admin form always has. Callers prove the
// actor's capability first; this enforces the program boundary.

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { resolveProgramForActor, type AdminActor } from "@/app/dashboard/admin/actions-shared";
import { notifyAnnouncement } from "@/lib/notifications";
import { recordIfAssistant, truncate } from "@/lib/ta-changes";

type Svc = ReturnType<typeof createServiceClient>;

export async function postAnnouncement(
  actor: AdminActor & { svc: Svc; userId: string },
  data: { programSlug: string; trackSlug?: string; message: string; expiresAt: string },
) {
  const { svc, userId } = actor;
  const programId = await resolveProgramForActor(actor, svc, data.programSlug);

  const { error } = await svc.from("announcements").insert({
    program_id: programId,
    track_slug: data.trackSlug || null,
    instructor_id: userId,
    message: data.message,
    expires_at: data.expiresAt,
  });

  if (error) throw new Error(error.message);

  if (data.trackSlug) {
    await recordIfAssistant(svc, actor, {
      trackSlug: data.trackSlug,
      programId,
      action: "announcement",
      summary: `Posted an announcement: "${truncate(data.message)}"`,
    });
  }

  // Fire-and-forget: email enrolled students (who haven't opted out). Never
  // let a delivery hiccup fail the instructor's post.
  after(() => notifyAnnouncement({
    programId: programId,
    trackSlug: data.trackSlug || null,
    message: data.message,
  }));

  // Fire-and-forget: push notification to enrolled students
  if (data.trackSlug) {
    after(() =>
      import("@/lib/push").then(({ sendPushToTrack }) =>
        sendPushToTrack({
          programId,
          trackSlug: data.trackSlug!,
          title: "New announcement",
          body: data.message.slice(0, 200),
          url: "/dashboard",
        })
      ),
    );
  }

  revalidatePath("/dashboard");
  return { success: true };
}
