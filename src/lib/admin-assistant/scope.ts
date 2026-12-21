import type { SupabaseClient } from "@supabase/supabase-js";
import type { Org } from "@/lib/programs/org";
import type { ScopedProgram } from "./shared";
import { allowedProgramIds, effectiveRoleInProgram, type ProgramGrant } from "@/lib/auth/program-access";

// Who Ask LXP may see. Brand first: learn.wearebcc.org is BCC only and
// learn.wearebgc.org is BGC only, whoever is signed in (the master tier
// included: the rule is that the two never show together). Hosts that are not
// a brand front door (the apex, previews, localhost) fall back to the program
// the host or switcher resolved to.

// Catalyst is the hub: it aggregates these programs and nothing else.
export const HUB_SLUGS = ["catalyst", "atg", "beyond-code-centers"];

type Row = ScopedProgram & { org: string | null };

export async function resolveAssistantPrograms(
  svc: SupabaseClient,
  args: { brand: Org | null; programSlug: string; canSwitchPrograms: boolean },
): Promise<ScopedProgram[]> {
  const slug = args.programSlug === "marketing" ? "catalyst" : args.programSlug;
  const strip = (r: Row): ScopedProgram => ({ id: r.id, slug: r.slug, name: r.name });

  if (args.brand) {
    const { data } = await svc.from("programs").select("id, slug, name, org").eq("org", args.brand);
    // Re-check the org on every row: the filter is the rule, this is the seatbelt.
    const inBrand = ((data ?? []) as Row[]).filter((r) => r.org === args.brand);
    // Super admins see every program of the brand. Program admins stay inside the program their host resolves to.
    const allowed = args.canSwitchPrograms ? inBrand : inBrand.filter((r) => (slug === "catalyst" ? HUB_SLUGS : [slug]).includes(r.slug));
    return allowed.map(strip);
  }

  const slugs = slug === "catalyst" ? HUB_SLUGS : [slug];
  const { data } = await svc.from("programs").select("id, slug, name, org").in("slug", slugs);
  return ((data ?? []) as Row[]).map(strip);
}

/**
 * Program boundary for Ask LXP. Super admins and the master pass unchanged.
 * Everyone else keeps only programs they hold (home stamp or grant) AND are
 * admin in (their own role at home, the granted role elsewhere). An empty
 * result means the caller answers 403: a role=admin user on a program host
 * they were never given must not read or change it.
 */
export function narrowToGrantedAdminPrograms(
  programs: ScopedProgram[],
  who: { role: string; isMaster: boolean; homeProgramId: string | null; grants: ProgramGrant[] },
  canSwitchPrograms: boolean,
): ScopedProgram[] {
  if (canSwitchPrograms || who.isMaster) return programs;
  const allowed = new Set(allowedProgramIds(who.homeProgramId, who.grants));
  return programs.filter(
    (p) => allowed.has(p.id) && effectiveRoleInProgram(who.role, who.homeProgramId, who.grants, p.id) === "admin",
  );
}
