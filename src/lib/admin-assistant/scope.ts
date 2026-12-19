import type { SupabaseClient } from "@supabase/supabase-js";
import type { Org } from "@/lib/programs/org";
import type { ScopedProgram } from "./shared";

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
