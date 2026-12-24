// Enrolling a learner in a course and removing them again. Shared by Admin →
// People and the Slack agent. Lives outside the "use server" action files so the
// Slack path (no cookie session) runs the exact same code. No email is sent by
// either function. Callers prove the actor's capability first; this enforces the
// program boundary.

import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { captureContact } from "@/lib/contacts";
import { assertStudentInActorProgram, assertStudentsReachable, assertTrackInActorProgram, resolveProgramForActor, type AdminActor } from "@/app/dashboard/admin/actions-shared";

type Svc = ReturnType<typeof createServiceClient>;
type Actor = AdminActor & { svc: Svc; userId: string };

export async function assignStudentTrackCore(actor: Actor, studentId: string, trackSlug: string, programSlug: string) {
  const { svc } = actor;
  const programId = await resolveProgramForActor(actor, svc, programSlug);
  await assertTrackInActorProgram(actor, svc, trackSlug);
  await assertStudentsReachable(actor, svc, [studentId]);

  const { error } = await svc.from("student_tracks").upsert(
    { student_id: studentId, track_slug: trackSlug, program_id: programId },
    // student_tracks is UNIQUE(student_id, track_slug): program_id is NOT part
    // of the constraint, so the conflict target must match it exactly or the
    // upsert throws "no unique or exclusion constraint matching the ON CONFLICT".
    { onConflict: "student_id,track_slug" },
  );

  if (error) throw new Error(error.message);

  // Enrollment records the learner as a contact for this program's brand. It is
  // not consent, and a failed capture never fails the enrollment.
  const { data: student } = await svc
    .from("students")
    .select("email, first_name, last_name, date_of_birth, is_test")
    .eq("id", studentId)
    .maybeSingle<{ email: string | null; first_name: string | null; last_name: string | null; date_of_birth: string | null; is_test: boolean | null }>();
  if (student?.email) {
    await captureContact(svc, {
      email: student.email,
      role: "learner",
      programId,
      firstName: student.first_name,
      lastName: student.last_name,
      dateOfBirth: student.date_of_birth,
      isTest: student.is_test === true,
      studentId,
      source: { type: "enrollment", table: "student_tracks", ref: `${studentId}:${trackSlug}` },
    });
  }

  revalidatePath("/dashboard", "page");
  return { success: true };
}

export async function removeStudentTrackCore(actor: Actor, studentId: string, trackSlug: string, programSlug: string) {
  const { svc } = actor;
  const programId = await resolveProgramForActor(actor, svc, programSlug);
  // Also covers the allowlist delete below, which has no program column.
  await assertTrackInActorProgram(actor, svc, trackSlug);

  const { error } = await svc
    .from("student_tracks")
    .delete()
    .eq("student_id", studentId)
    .eq("track_slug", trackSlug)
    .eq("program_id", programId);

  if (error) throw new Error(error.message);

  // Revoke the invite too, or this unenrollment silently undoes itself: on an
  // invite-only program (`requireInviteLink`), deferred-setup re-enrolls from
  // `allowed_signup_emails` on EVERY sign-in via an upsert that only ever adds
  // (src/lib/auth/deferred-setup.ts). Enrollment without an allowlist row is
  // fine, so an admin can still assign a track without inviting.
  const { data: student } = await svc
    .from("students")
    .select("email")
    .eq("id", studentId)
    .maybeSingle<{ email: string | null }>();

  if (student?.email) {
    // Allowlist emails are stored lowercase (deferred-setup looks them up with
    // email.toLowerCase()); PK is (email, track_slug), so no program filter.
    const { error: allowErr } = await svc
      .from("allowed_signup_emails")
      .delete()
      .eq("email", student.email.toLowerCase())
      .eq("track_slug", trackSlug);
    if (allowErr) throw new Error(allowErr.message);
  }

  revalidatePath("/dashboard", "page");
  return { success: true };
}

/** Put a learner in a cohort (students.cohort_id), inside the actor's program. */
export async function setStudentCohortCore(actor: Actor, studentId: string, cohortId: string) {
  const { svc } = actor;
  await assertStudentInActorProgram(actor, svc, studentId);
  const { error } = await svc.from("students").update({ cohort_id: cohortId }).eq("id", studentId);
  if (error) throw new Error(error.message);
  return { success: true };
}
