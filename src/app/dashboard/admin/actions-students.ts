"use server";

import { setStudentCohortCore } from "@/lib/admin-core/enrollment";
import { after } from "next/server";

import { revalidatePath } from "next/cache";
import { requireManager, requireAdmin, assertStudentInActorProgram, resolveProgramForActor, allowedProgramIdsForActor, allowedTrackSlugsForActor, logAdminAccess } from "./actions-shared";
import { loadAttendanceRoster, type AttendanceRosterPage } from "@/lib/attendance-roster";
import { getStaffCohortSlugs } from "@/lib/programs/staff-cohort";
import { loadAttendanceExportExtras, type ExportExtras } from "@/lib/admin/attendance-export";
import { allowedProgramIds } from "@/lib/auth/program-access";
import { getHomeProgramForTrack } from "@/lib/programs";
import { assignableRoles, canAssignRole, canSwitchPrograms } from "@/lib/roles";
import { isMasterEmail } from "@/lib/auth/admins";
import { enqueueContactSync } from "@/lib/contact-sync";
import { captureContact } from "@/lib/contacts";
import { emailPattern, sameEmail } from "@/lib/email-match";

// Whether the acting user is a master (the only tier that may grant super_admin).
// requireManager doesn't return the email, so resolve it once here.
async function resolveActor(
  svc: Awaited<ReturnType<typeof requireManager>>["svc"],
  userId: string,
) {
  const { data } = await svc.from("students").select("email").eq("id", userId).maybeSingle<{ email: string | null }>();
  return { isMaster: isMasterEmail(data?.email) };
}

export type CohortRow = {
  id: string;
  name: string;
  display_name: string;
  track_slug: string;
  start_date: string | null;
  total_weeks: number | null;
};

export async function deleteStudentAction(studentId: string) {
  const actor = await requireManager();
  const { svc } = actor;
  // Stay within the actor's program — a program admin can't delete another
  // tenant's student by passing a foreign id (the service client bypasses RLS).
  await assertStudentInActorProgram(actor, svc, studentId);

  // Delete attendance records first (no foreign key to auth)
  const { error: attendanceError } = await svc.from("attendance").delete().eq("student_id", studentId);
  if (attendanceError) throw new Error(`Failed to delete attendance: ${attendanceError.message}`);

  // Delete auth user first so re-registration is possible if DB delete fails
  const { error: authError } = await svc.auth.admin.deleteUser(studentId);
  // Log but don't throw on auth errors - user might already be deleted
  if (authError) {
    console.error("Auth delete failed (may already be deleted):", authError);
  }

  // Finally delete the student record (this is the source of truth)
  const { error } = await svc.from("students").delete().eq("id", studentId);
  if (error) throw new Error(error.message);

  return { success: true };
}

export async function updateStudentAction(
  studentId: string,
  field: "role" | "cohort_id" | "first_name" | "last_name",
  value: string
) {
  const actor = await requireManager();
  const { svc, userId, role: actorRole } = actor;
  // Stay within the actor's program before any role/cohort/name mutation.
  await assertStudentInActorProgram(actor, svc, studentId);

  // Names print on certificates and the Zoom join — keep them trimmed and
  // bounded, and never blank a name that's already set (clearing would
  // re-trigger the name-capture overlay on the student's next visit).
  if (field === "first_name" || field === "last_name") {
    const trimmed = value.trim().slice(0, 80);
    if (!trimmed) throw new Error("Name can't be empty.");
    const { error } = await svc
      .from("students")
      .update({ [field]: trimmed })
      .eq("id", studentId);
    if (error) throw new Error(error.message);
    return { success: true };
  }

  // Role changes are privilege-sensitive: enforce the tier hierarchy so an
  // admin can't escalate anyone (incl. themselves) to a role at or above their
  // own. Only a master may grant super_admin. cohort_id changes are unaffected.
  if (field === "role") {
    if (studentId === userId) throw new Error("You can't change your own role.");
    const { isMaster } = await resolveActor(svc, userId);
    const { data: target } = await svc
      .from("students")
      .select("role")
      .eq("id", studentId)
      .maybeSingle<{ role: string }>();
    if (!canAssignRole(actorRole, isMaster, target?.role ?? "", value)) {
      throw new Error("You don't have permission to assign that role.");
    }
  }

  if (field === "cohort_id") return setStudentCohortCore(actor, studentId, value);

  const { error } = await svc
    .from("students")
    .update({ [field]: value })
    .eq("id", studentId);
  if (error) throw new Error(error.message);
  return { success: true };
}

// Auth is platform-wide but the People list is program-scoped and drops test
// accounts, so "search under People" sent a BGC admin hunting for a Catalyst
// instructor who could never appear there. Say where the account actually is
// and what unblocks it. Another program's name stays out of the message.
async function describeExistingAccount(
  actor: Awaited<ReturnType<typeof requireManager>>,
  email: string,
): Promise<string> {
  const { data: rows } = await actor.svc
    .from("students")
    .select("program_id, email")
    .ilike("email", emailPattern(email.trim()));
  const [existing] = sameEmail(rows as { program_id: string | null; email: string }[] | null, email.trim());
  if (!existing) {
    return "That email has a sign-in but no profile. Contact an engineer to finish or remove it.";
  }
  const here =
    canSwitchPrograms(actor.role) ||
    actor.isMaster ||
    (!!existing.program_id && allowedProgramIds(actor.programId, actor.grants).includes(existing.program_id));
  return here
    ? "That email already has an account here. Search for them under People — they may just need a course assignment."
    : "That email already has an account in another program. Ask the platform owner to grant them access to this program.";
}

export async function addStudentAction(data: {
  email: string;
  first_name: string;
  last_name: string;
  role: "student" | "instructor" | "admin" | "super_admin";
  cohort_id: string | null;
  /** The program the admin is standing in. A super-admin's home stamp is
   *  usually Catalyst, so filing under it put a person added from the BGC
   *  People list into Catalyst, where the BGC list can't show them. */
  programSlug?: string;
}) {
  const actor = await requireManager();
  const { svc, userId, role: actorRole } = actor;
  // resolveProgramForActor also authorizes: a program admin can only file a
  // person under a program they hold.
  const programId = data.programSlug
    ? await resolveProgramForActor(actor, svc, data.programSlug)
    : actor.programId;
  if (!programId) {
    throw new Error("Calling admin has no program — refusing to create student");
  }

  // Can't create someone at a tier you're not allowed to grant (e.g. an admin
  // minting another admin). Same hierarchy as role changes.
  const { isMaster } = await resolveActor(svc, userId);
  if (!assignableRoles(actorRole, isMaster).includes(data.role)) {
    throw new Error("You don't have permission to create a user with that role.");
  }

  // Create auth user (sends magic link invite)
  const { data: authUser, error: authError } = await svc.auth.admin.createUser({
    email: data.email,
    email_confirm: true,
  });

  if (authError) {
    // Expected failures must be RETURNED, not thrown: Next.js redacts thrown
    // server-action errors in production (digest only), so the admin saw a
    // blank "Server Components render" crash instead of "already registered".
    const exists = /already (been )?registered/i.test(authError.message);
    return {
      success: false as const,
      error: exists ? await describeExistingAccount(actor, data.email) : authError.message,
    };
  }
  if (!authUser.user) {
    return { success: false as const, error: "Failed to create user" };
  }

  // Insert student record — pinned to the calling admin's program so
  // program-scoped RLS (program_rls.sql) lets the new user read their
  // data, AND so admins can't manufacture students outside their program.
  const { error: studentError } = await svc.from("students").insert({
    id: authUser.user.id,
    email: data.email,
    first_name: data.first_name,
    last_name: data.last_name,
    role: data.role,
    cohort_id: data.cohort_id || null,
    program_id: programId,
  });

  if (studentError) {
    // Rollback: delete auth user if student insert fails to avoid ghost account
    // We can't await this - don't block on cleanup, but log the error
    svc.auth.admin.deleteUser(authUser.user.id).catch((e) => {
      console.error("Failed to cleanup auth user after student insert failure:", e);
    });
    throw new Error(studentError.message);
  }

  // Auto-subscribe staff-enrolled students to the Mailchimp newsletter. The
  // program allowlist (Catalyst / Beyond Code Centers / Forte) is enforced
  // inside the mailchimp destination, so we just resolve the calling admin's slug.
  if (data.role === "student") {
    const { data: prog } = await svc
      .from("programs")
      .select("slug")
      .eq("id", programId)
      .maybeSingle();
    if (prog?.slug) {
      after(() => enqueueContactSync({
        email: data.email,
        firstName: data.first_name,
        lastName: data.last_name,
        programSlug: prog.slug,
      }));
    }
    after(() =>
      captureContact(svc, {
        email: data.email,
        role: "learner",
        firstName: data.first_name,
        lastName: data.last_name,
        programId,
        studentId: authUser.user.id,
        source: { type: "admin_add", table: "students", ref: authUser.user.id },
      }),
    );
  }

  return {
    success: true as const,
    student: {
      id: authUser.user.id,
      email: data.email,
      first_name: data.first_name,
      last_name: data.last_name,
      role: data.role,
      cohort_id: data.cohort_id || null,
    },
  };
}

export async function updateCohortAction(
  cohortId: string,
  data: { display_name?: string; start_date?: string; total_weeks?: number }
) {
  const { svc } = await requireManager();
  const { error } = await svc.from("cohorts").update(data).eq("id", cohortId);
  if (error) throw new Error(error.message);
  return { success: true };
}

export async function createCohortAction(data: {
  track_slug: string;
  display_name: string;
  start_date?: string | null;
  total_weeks?: number | null;
}): Promise<{ success: true; cohort: CohortRow }> {
  const actor = await requireManager();
  const { svc } = actor;

  const name = data.display_name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  // A cohort belongs to the program that owns its TRACK, not to whichever
  // program the admin happens to be stamped with.
  //
  // Stamping the actor's own program meant a super-admin (stamped Catalyst)
  // making a cohort for a standalone program's track — Field Ready, Beyond the
  // Game — filed it under Catalyst while it pointed at another program's
  // course. The admin page lists cohorts with `.in("program_id", programIds)`,
  // so the new cohort then showed up in the wrong program's list and was
  // missing from the right one. It looked like the create had failed.
  //
  // `resolveProgramForActor` also does the authorization: a program admin
  // cannot create a cohort in a program they hold no grant for. super_admins
  // legitimately cross programs, which is the case that was broken.
  const home = getHomeProgramForTrack(data.track_slug);
  const programId = home
    ? await resolveProgramForActor(actor, svc, home.slug)
    : actor.programId;

  const { data: cohort, error } = await svc
    .from("cohorts")
    .insert({
      name,
      display_name: data.display_name,
      track_slug: data.track_slug,
      start_date: data.start_date ?? null,
      total_weeks: data.total_weeks ?? null,
      program_id: programId,
    })
    .select("id, name, display_name, track_slug, start_date, total_weeks")
    .single<CohortRow>();

  if (error) throw new Error(error.message);

  revalidatePath("/dashboard/admin");
  return { success: true, cohort: cohort! };
}

// Demographic columns for the attendance CSV, fetched on click so they never
// ride along with the page. Same audit trail as other exports.
export async function getAttendanceExportExtras(
  studentIds: string[],
): Promise<Record<string, ExportExtras>> {
  const actor = await requireAdmin();
  const extras = await loadAttendanceExportExtras(actor.svc, studentIds, allowedProgramIdsForActor(actor));
  logAdminAccess(actor.svc, {
    actorUserId: actor.userId,
    programId: actor.programId ?? null,
    action: "export",
    resource: "attendance_csv_demographics",
    rowCount: Object.keys(extras).length,
  });
  return extras;
}

// One page of an enrolled course's learners (names, emails) for the Attendance
// grid. Same course boundary as Student work: instructors and scoped admins
// only reach the courses they may manage. Read-only, so nothing to revalidate.
export async function listAttendanceRoster(
  programSlug: string,
  track: string,
  opts: { q?: string; offset?: number } = {},
): Promise<AttendanceRosterPage> {
  const actor = await requireAdmin();
  const { svc } = actor;
  await resolveProgramForActor(actor, svc, programSlug);
  const allowed = await allowedTrackSlugsForActor(actor, svc);
  if (allowed && !allowed.has(track)) return { rows: [], total: 0 };
  const staffCohort = (await getStaffCohortSlugs(svc)).has(track);
  return loadAttendanceRoster(svc, { track, staffCohort, q: opts.q, offset: opts.offset });
}
