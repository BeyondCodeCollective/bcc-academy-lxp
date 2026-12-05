import { cache } from "react";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { isMasterEmail } from "@/lib/auth/admins";
import { canSwitchPrograms } from "@/lib/roles";

/**
 * Who may steer program context with the `program-override` cookie.
 *
 * The cookie is plain, client-writable state, and server code reads the
 * resolved program as the scope for staff reads. Honoring it unconditionally
 * let anyone pick a program they have nothing to do with. Gating it to
 * super_admin/master is not an option either: login, the enrolled-learner
 * self-heal, the grant switcher and the admin course lists all set it for
 * ordinary accounts, because every program now lives on the apex.
 *
 * So the gate is entitlement: a signed-in person may point the cookie at a
 * program they belong to.
 *   - super_admin / master      → any program
 *   - everyone else             → home program (students.program_id), any
 *                                 staff_program_access grant, any program
 *                                 they are enrolled in or assigned to teach
 *   - signed out                → only the public preview contexts that
 *                                 `?as=` sets in the proxy
 */

/** Mirrors VALID_PREVIEW_SLUGS in src/proxy.ts. */
const PUBLIC_OVERRIDE_SLUGS: ReadonlySet<string> = new Set(["marketing", "catalyst"]);

type Entitlement = "all" | ReadonlySet<string>;

// Cross-request TTL cache, same window as the session profile cache: the
// override is read on nearly every signed-in request, and enrollments or
// grants changing mid-minute only delays a new program by up to 60s.
const TTL_MS = 60_000;
const store = new Map<string, { value: Entitlement; ts: number }>();

async function loadEntitlement(userId: string, email: string | null): Promise<Entitlement | null> {
  if (isMasterEmail(email)) return "all";
  const svc = createServiceClient();
  const [student, grants, enrolled, teaching] = await Promise.all([
    svc.from("students").select("role, program_id").eq("id", userId).maybeSingle<{ role: string | null; program_id: string | null }>(),
    svc.from("staff_program_access").select("program_id").eq("student_id", userId),
    svc.from("student_tracks").select("program_id").eq("student_id", userId),
    svc.from("instructor_tracks").select("program_id").eq("student_id", userId),
  ]);
  if (student.error || grants.error || enrolled.error || teaching.error) return null;
  if (canSwitchPrograms(student.data?.role ?? "")) return "all";

  const ids = new Set<string>();
  if (student.data?.program_id) ids.add(student.data.program_id);
  for (const rows of [grants.data, enrolled.data, teaching.data]) {
    for (const r of rows ?? []) if (r.program_id) ids.add(r.program_id as string);
  }
  if (ids.size === 0) return new Set();

  const { data, error } = await svc.from("programs").select("slug").in("id", [...ids]);
  if (error) return null;
  return new Set((data ?? []).map((r) => r.slug as string));
}

/** Whether the current request's user may use `slug` as their program override. */
export const mayUseProgramOverride = cache(async (slug: string): Promise<boolean> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return PUBLIC_OVERRIDE_SLUGS.has(slug);

  // Only a positive answer is served from cache. A miss re-reads, so someone
  // enrolled a moment ago (join link, auth callback) is never bounced into
  // the marketing shell by a stale entry while the self-heal redirects them.
  const hit = store.get(userId);
  if (hit && Date.now() - hit.ts < TTL_MS && allows(hit.value, slug)) return true;

  const email = typeof data.claims.email === "string" ? data.claims.email : null;
  const loaded = await loadEntitlement(userId, email);
  // Fail closed, and don't cache the failure: a read error costs one request
  // its override, never hands out a program.
  if (!loaded) {
    console.error("program-override entitlement read failed; ignoring override");
    return false;
  }
  store.set(userId, { value: loaded, ts: Date.now() });
  return allows(loaded, slug);
});

function allows(entitlement: Entitlement, slug: string): boolean {
  return entitlement === "all" || entitlement.has(slug);
}
