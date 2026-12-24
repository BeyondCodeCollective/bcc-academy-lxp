import { createServiceClient } from "@/lib/supabase/server";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { hasCapability, canSwitchPrograms } from "@/lib/roles";
import { getHomeProgramForTrack, getProgramBySlug } from "@/lib/programs";
import { resolveProgramScope, type ProgramScope } from "@/lib/programs/scope";
import type { Capability } from "@/lib/roles";
import { isMasterEmail } from "@/lib/auth/admins";
import { isPreviewingAsStudent } from "@/lib/auth/preview-mode";
import {
  getProgramGrants,
  allowedProgramIds,
  allowedTrackSlugs,
  effectiveRoleInProgram,
  type ProgramGrant,
} from "@/lib/auth/program-access";

export async function requireCapability(capability: Capability) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/");

  const svc = createServiceClient();
  const { data: student } = await svc
    .from("students")
    .select("role, program_id, email")
    .eq("id", user.id)
    .single<{ role: string; program_id: string | null; email: string | null }>();

  const role = student?.role ?? "";
  // The master (owner) is the top tier and bypasses every capability check.
  // Below it the ladder is cumulative (see ROLE_CAPABILITIES): a super_admin
  // holds everything an admin does, across programs.
  const isMaster = isMasterEmail(student?.email);
  if (!isMaster && !hasCapability(role, capability)) throw new Error("Not authorized");
  // A super-admin previewing as a student is treated as a student — block
  // admin mutations until they exit preview.
  // Redirect rather than throw: admin pages call this during render, concurrently
  // with the admin layout's own preview redirect, and a thrown error there races it
  // (a render error instead of a clean refusal). redirect() still throws (NEXT_REDIRECT),
  // so no code after this line runs, in a page, a server action or a route handler.
  if (await isPreviewingAsStudent(role)) {
    redirect("/dashboard");
  }
  // Cross-program grants (see lib/auth/program-access). Fetched here so every
  // downstream boundary check below sees the same picture.
  const grants = await getProgramGrants(user.id);
  return { svc, userId: user.id, role, programId: student?.program_id ?? null, isMaster, grants };
}

// Shorthand aliases used by domain files.
export const requireAdmin = () => requireCapability("access_admin_panel");
export const requireManager = () => requireCapability("manage_students");

export async function requireSuperAdmin() {
  const result = await requireAdmin();
  if (!canSwitchPrograms(result.role)) throw new Error("Not authorized");
  return result;
}

// Records a super-admin view/export/delete against identifiable respondent
// data. Fire-and-forget — we'd rather let the admin see their data than
// make them wait on an audit insert or hard-fail on its failure. Errors
// log asynchronously.
export function logAdminAccess(
  svc: ReturnType<typeof createServiceClient>,
  args: {
    // Null when the actor is the platform itself — the nightly Sentinel applying
    // an auto-fix has no signed-in user. admin_access_log.actor_user_id is
    // nullable, so this needs no migration.
    actorUserId: string | null;
    programId: string | null;
    action: "view" | "export" | "delete" | "send_invite" | "apply_fix" | "auto_fix";
    resource: string;
    rowCount?: number;
    metadata?: Record<string, unknown>;
  },
): void {
  void svc
    .from("admin_access_log")
    .insert({
      actor_user_id: args.actorUserId,
      program_id: args.programId,
      action: args.action,
      resource: args.resource,
      row_count: args.rowCount ?? null,
      metadata: args.metadata ?? null,
    })
    .then(({ error }) => {
      if (error) {
        console.error("admin_access_log insert failed:", {
          code: error.code,
          message: error.message,
        });
      }
    });
}

// Resolves a program UUID from its slug using the service client.
// Used by actions that receive programSlug as a parameter rather than
// resolving it from the current host.
export async function programIdFromSlug(
  svc: ReturnType<typeof createServiceClient>,
  slug: string,
): Promise<string> {
  const { data, error } = await svc
    .from("programs")
    .select("id")
    .eq("slug", slug)
    .single();
  if (error || !data) throw new Error(`Program not found: ${slug}`);
  return data.id;
}

// Authorization context returned by requireCapability/requireAdmin/requireManager.
export type ActorContext = {
  role: string;
  programId: string | null;
  isMaster?: boolean;
  // Cross-program grants. Absent on hand-built contexts (older call sites) —
  // treated as "no grants", i.e. the old home-program-only behavior.
  grants?: ProgramGrant[];
};

// The programs an actor may act in: their home stamp plus every grant.
function actorProgramIds(actor: ActorContext): string[] {
  return allowedProgramIds(actor.programId ?? null, actor.grants ?? []);
}

// Resolves a client-supplied programSlug to its UUID AND enforces that the actor
// is allowed to act on it. Capability checks (requireAdmin etc.) only prove the
// actor holds a role SOMEWHERE — they do not bind the action to the actor's own
// program. Without this, a program-A admin/instructor could pass programSlug="b"
// and read or mutate another tenant's data (the service client bypasses RLS, so
// there is no second line of defense). super_admins (switch_programs) legitimately
// operate across programs and are allowed through.
export async function resolveProgramForActor(
  actor: ActorContext,
  svc: ReturnType<typeof createServiceClient>,
  programSlug: string,
): Promise<string> {
  const targetId = await programIdFromSlug(svc, programSlug);
  // super_admins (switch_programs) and the master owner legitimately operate
  // across programs.
  if (canSwitchPrograms(actor.role) || actor.isMaster) return targetId;
  if (!actorProgramIds(actor).includes(targetId)) {
    throw new Error("Not authorized for this program");
  }
  return targetId;
}

// Same boundary for actions keyed on a studentId rather than a programSlug:
// confirm the target student belongs to the actor's program (super_admins pass).
// Program SLUGS the actor may manage courses in, or null when they see every
// program (super_admin / master). Server components use this to scope the
// Manage Courses list and the Edit Course page the same way the course actions
// scope their writes.
export async function allowedProgramSlugsForActor(
  actor: ActorContext,
  svc: ReturnType<typeof createServiceClient>,
): Promise<string[] | null> {
  if (canSwitchPrograms(actor.role) || actor.isMaster) return null;
  const ids = actorProgramIds(actor);
  if (ids.length === 0) return [];
  const { data } = await svc.from("programs").select("slug").in("id", ids);
  return (data ?? []).map((r) => r.slug as string);
}

// Program IDs the actor may act in, or null when they see every program
// (super_admin / master). The ID-keyed twin of allowedProgramSlugsForActor,
// for tables that carry program_id (landing_pages) rather than a slug.
export function allowedProgramIdsForActor(actor: ActorContext): string[] | null {
  if (canSwitchPrograms(actor.role) || actor.isMaster) return null;
  return actorProgramIds(actor);
}

// Track slugs the actor may see, or null for everything (super_admin / master).
// A program admin sees every course in their program(s): the TS-config tracks
// homed there plus the Course Builder tracks in track_overrides. Track-scoped
// grants narrow a granted program to the named courses. Used to scope
// registration-shaped surfaces (Signups) that key on track_slug, not program.
export async function allowedTrackSlugsForActor(
  actor: ActorContext,
  svc: ReturnType<typeof createServiceClient>,
): Promise<Set<string> | null> {
  if (canSwitchPrograms(actor.role) || actor.isMaster) return null;
  const ids = actorProgramIds(actor);
  const out = new Set<string>();
  if (ids.length === 0) return out;

  const [{ data: programRows }, { data: overrideRows }] = await Promise.all([
    svc.from("programs").select("id, slug").in("id", ids),
    svc.from("track_overrides").select("track_slug, program_id").in("program_id", ids),
  ]);
  const slugById = new Map(
    ((programRows ?? []) as { id: string; slug: string }[]).map((r) => [r.id, r.slug]),
  );
  const narrowed = (programId: string) =>
    allowedTrackSlugs(actor.programId ?? null, actor.grants ?? [], programId);

  for (const programId of ids) {
    const slug = slugById.get(programId);
    const only = narrowed(programId);
    if (slug) {
      for (const t of getProgramBySlug(slug).tracks) {
        if (getHomeProgramForTrack(t.slug)?.slug !== slug) continue;
        if (!only || only.includes(t.slug)) out.add(t.slug);
      }
    }
    for (const r of (overrideRows ?? []) as { track_slug: string; program_id: string }[]) {
      if (r.program_id !== programId) continue;
      if (!only || only.includes(r.track_slug)) out.add(r.track_slug);
    }
  }
  return out;
}

// Landing pages belong to a program (program_id) or to the platform (null).
// A program admin may touch only pages filed under their program(s); a
// platform page is out of reach. super_admins and the master pass.
export function assertLandingPageInActorProgram(
  actor: ActorContext,
  page: { program_id: string | null },
): void {
  const allowed = allowedProgramIdsForActor(actor);
  if (allowed === null) return;
  if (!page.program_id || !allowed.includes(page.program_id)) {
    throw new Error("Not authorized for this landing page");
  }
}

export async function assertStudentInActorProgram(
  actor: ActorContext,
  svc: ReturnType<typeof createServiceClient>,
  studentId: string,
): Promise<void> {
  if (canSwitchPrograms(actor.role) || actor.isMaster) return;
  const { data } = await svc
    .from("students")
    .select("program_id")
    .eq("id", studentId)
    .maybeSingle<{ program_id: string | null }>();
  if (!data?.program_id || !actorProgramIds(actor).includes(data.program_id)) {
    throw new Error("Not authorized for this student");
  }
}

// Same boundary for actions keyed on a trackSlug: confirm the track belongs to
// the actor's program (super_admins/master pass). TS-config tracks resolve via
// their home program; Course Builder tracks exist only in track_overrides.
export async function assertTrackInActorProgram(
  actor: ActorContext,
  svc: ReturnType<typeof createServiceClient>,
  trackSlug: string,
): Promise<void> {
  if (canSwitchPrograms(actor.role) || actor.isMaster) return;
  const allowed = actorProgramIds(actor);
  if (allowed.length === 0) throw new Error("Not authorized for this track");
  // A track-scoped grant (e.g. "Catalyst, but only Homes for the Summer")
  // narrows further: holding the program is not enough if the grant named a
  // different course.
  const assertTrackAllowedIn = (programId: string) => {
    if (!allowed.includes(programId)) throw new Error("Not authorized for this track");
    const slugs = allowedTrackSlugs(actor.programId ?? null, actor.grants ?? [], programId);
    if (slugs && !slugs.includes(trackSlug)) {
      throw new Error("Not authorized for this track");
    }
  };
  const homeSlug = getHomeProgramForTrack(trackSlug)?.slug;
  if (homeSlug) {
    assertTrackAllowedIn(await programIdFromSlug(svc, homeSlug));
    return;
  }
  const { data } = await svc
    .from("track_overrides")
    .select("program_id")
    .eq("track_slug", trackSlug)
    .maybeSingle<{ program_id: string | null }>();
  if (!data?.program_id) throw new Error("Not authorized for this track");
  assertTrackAllowedIn(data.program_id);
}

// Programs where the actor's role is admin, or null when they see every program.
// A browsed or enrolled program is not an administered one, so anything that
// shows respondent or learner data by program must intersect with this.
export function adminProgramIdsForActor(actor: ActorContext): string[] | null {
  if (canSwitchPrograms(actor.role) || actor.isMaster) return null;
  return actorProgramIds(actor).filter(
    (id) =>
      effectiveRoleInProgram(actor.role, actor.programId ?? null, actor.grants ?? [], id) === "admin",
  );
}

// The analytics scope for the browsed program, emptied when the actor does not
// administer it (the host and the override cookie decide what is browsed).
export async function resolveAdminScope(actor: ActorContext, programSlug: string): Promise<ProgramScope> {
  const scope = await resolveProgramScope(programSlug);
  const allowed = adminProgramIdsForActor(actor);
  if (allowed === null || scope.ids.every((id) => allowed.includes(id))) return scope;
  return { slugs: [], ids: [] };
}

// Learners an actor may enroll, certify or assign. Wider than
// assertStudentInActorProgram (which guards edits and deletes) because apex
// signups are stamped with another program: enrollment in the actor's courses
// counts too. Super admins appear on every program's People list.
export async function assertStudentsReachable(
  actor: ActorContext,
  svc: ReturnType<typeof createServiceClient>,
  studentIds: string[],
): Promise<void> {
  if (canSwitchPrograms(actor.role) || actor.isMaster) return;
  const programs = actorProgramIds(actor);
  const tracks = (await allowedTrackSlugsForActor(actor, svc)) ?? new Set<string>();
  const ids = [...new Set(studentIds)];
  // Chunked: the ids travel in the request URL.
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const [people, enrolled] = await Promise.all([
      svc.from("students").select("id, role, program_id").in("id", chunk),
      svc.from("student_tracks").select("student_id, track_slug, program_id").in("student_id", chunk),
    ]);
    const reachable = new Set<string>();
    for (const p of (people.data ?? []) as { id: string; role: string; program_id: string | null }[]) {
      if (p.role === "super_admin" || (p.program_id && programs.includes(p.program_id))) reachable.add(p.id);
    }
    for (const e of (enrolled.data ?? []) as { student_id: string; track_slug: string; program_id: string | null }[]) {
      if (tracks.has(e.track_slug)) reachable.add(e.student_id);
    }
    if (chunk.some((id) => !reachable.has(id))) throw new Error("Not authorized for this student");
  }
}

export type AdminActor = ActorContext;
