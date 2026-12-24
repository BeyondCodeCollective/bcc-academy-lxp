import type { createServiceClient } from "@/lib/supabase/server";
import { isPrivilegedEmail, isStaffEmail } from "@/lib/auth/admins";

/** `ilike` reads `_` and `%` as wildcards, and both can appear in an email. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

/**
 * Which of these courses may this account be enrolled in by itself?
 *
 * Course slugs reach sign-in setup from the address bar (`?track=`, `?join=`),
 * so every one is checked here before the service key writes an enrollment.
 * Same rules as the join and login gates: already enrolled, allowlisted,
 * invited, BCC/BGC staff, or a course with no allowlist that is not archived.
 * A failed lookup denies; the next sign-in retries.
 */
export async function entitledTracks<T extends { slug: string; programId: string }>(
  admin: ReturnType<typeof createServiceClient>,
  userId: string,
  email: string,
  tracks: T[],
): Promise<T[]> {
  if (tracks.length === 0) return [];
  const address = email.trim().toLowerCase();
  if (address && (isPrivilegedEmail(address) || isStaffEmail(address))) return tracks;

  const { data: enrolled, error: enrolledErr } = await admin
    .from("student_tracks")
    .select("track_slug")
    .eq("student_id", userId);
  if (enrolledErr) console.error("[track-entitlement] enrollments:", enrolledErr.message);
  const mine = new Set((enrolled ?? []).map((r) => r.track_slug as string));

  const allowed = await Promise.all(
    tracks.map(async ({ slug, programId }) => {
      if (mine.has(slug)) return true;

      if (address) {
        const [listed, invited] = await Promise.all([
          admin.from("allowed_signup_emails").select("email").eq("track_slug", slug).eq("email", address).limit(1),
          admin.from("invites").select("token").eq("track_slug", slug).ilike("email", escapeLike(address)).limit(1),
        ]);
        if (listed.data?.length || invited.data?.length) return true;
      }

      const [list, course] = await Promise.all([
        admin.from("allowed_signup_emails").select("email", { count: "exact", head: true }).eq("track_slug", slug),
        admin.from("track_overrides").select("archived_at").eq("program_id", programId).eq("track_slug", slug).maybeSingle(),
      ]);
      if (list.error || course.error) {
        console.error("[track-entitlement] open check:", (list.error ?? course.error)?.message);
        return false;
      }
      return list.count === 0 && !course.data?.archived_at;
    }),
  );

  return tracks.filter((t, i) => {
    if (!allowed[i]) console.warn("[track-entitlement] refused enrollment:", userId, t.slug);
    return allowed[i];
  });
}
