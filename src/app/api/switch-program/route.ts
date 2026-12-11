import { NextResponse, type NextRequest } from "next/server";
import { getSessionContext } from "@/lib/auth/session";
import { canSwitchPrograms, canAccessAdminPanel } from "@/lib/roles";
import { getJoinablePrograms } from "@/lib/programs";
import { filterProgramsForViewer } from "@/lib/programs/brand-server";
import { listDynamicPrograms } from "@/lib/programs/server";
import { getGrantedProgramSlugs } from "@/lib/auth/program-access";
import { createServiceClient } from "@/lib/supabase/server";

// Sets the program-override cookie and sends you on.
//
// The switcher in the user menu does this from the client, which is fine when
// you can see it. This exists so a SERVER-rendered page can offer the same
// thing: the "No program selected" screen on the apex needs to hand a
// super-admin a working way out, and a page can't set a cookie.
//
// Same cookie, same lifetime, and a full navigation afterwards — the program is
// resolved server-side from the cookie, so a client-side push would serve the
// cached route and appear to do nothing (the bug fixed in #441).

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx?.userId) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  const slug = request.nextUrl.searchParams.get("slug") ?? "";
  // Who may switch: super-admins anywhere; a cross-program grant holder
  // (staff_program_access) into exactly their granted programs or home
  // program. Anyone else is bounced — without this, any signed-in learner
  // could hand themselves another program's admin context by URL.
  const role = ctx.student?.role ?? "";
  if (!canSwitchPrograms(role)) {
    if (!canAccessAdminPanel(role)) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    const allowed = new Set(await getGrantedProgramSlugs(ctx.userId));
    const { data: me } = await createServiceClient()
      .from("students")
      .select("programs(slug)")
      .eq("id", ctx.userId)
      .maybeSingle();
    const home = (Array.isArray(me?.programs) ? me?.programs[0] : me?.programs) as
      | { slug: string }
      | undefined;
    if (home?.slug) allowed.add(home.slug);
    if (!allowed.has(slug)) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
  }

  // Allowlist from the real program registry — never trust the query string as
  // a cookie value.
  // On a brand host only that brand's programs are switchable (master users are unconfined).
  const target =
    (await filterProgramsForViewer(getJoinablePrograms())).find((p) => p.slug === slug) ??
    (await filterProgramsForViewer(await listDynamicPrograms())).find((p) => p.slug === slug);
  if (!target) {
    return NextResponse.redirect(new URL("/dashboard/admin", request.url));
  }

  // Relative paths only, so this can't be turned into an open redirect.
  const nextParam = request.nextUrl.searchParams.get("next");
  const destination =
    nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")
      ? nextParam
      : "/dashboard/admin";

  const res = NextResponse.redirect(new URL(destination, request.url));
  res.cookies.set("program-override", target.slug, {
    path: "/",
    maxAge: 60 * 60 * 24,
    sameSite: "lax",
  });
  return res;
}
