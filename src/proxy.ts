import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { authCookieDomain } from "@/lib/supabase/cookie-domain";
import { safeNextPath } from "@/lib/auth/next-path";
import { canAccessAdminPanel } from "@/lib/roles";
import { courseNotOver } from "@/lib/auth/course-window";
import {
  getProgramByDomain,
  getProgramBySlug,
} from "@/lib/programs";
import { LEARN_LIVE, LEARN_ON_DEMAND } from "@/lib/bcc-site-nav";
import { shouldRedirectEventsToLearn, shouldRedirectLibraryToLearn, shouldServeLearnAtRoot, shouldServeEventsAtRoot } from "@/lib/programs/entryway";
import { brandForHost } from "@/lib/programs/brand";
import {
  buildStrictScriptPolicy,
  CSP_REPORT_ONLY_HEADER,
} from "@/lib/csp-report-only";

// Preview override: lets a reviewer flip into a specific program experience
// on a non-production host (Vercel preview URL, vercel.app alias, localhost)
// via ?as=marketing|catalyst. With the Catalyst consolidation there's only
// one program, but the preview override is still useful for switching between
// marketing and the authenticated program view on non-production hosts.
const VALID_PREVIEW_SLUGS = new Set([
  "marketing",
  "catalyst",
]);

/** The one hostname the platform is served from. Everything from the
 *  per-program-subdomain era (catalyst.bccacademy.io and friends) still has
 *  live DNS pointing at Vercel, and because those hosts aren't in DOMAIN_MAP
 *  they fell through to the default program and quietly served a SECOND, fully
 *  working copy of the whole app. That splits sessions (auth cookies set on the
 *  apex don't reach a subdomain, so people look logged out for no reason),
 *  duplicates every public page for crawlers, and puts URLs into circulation
 *  that nobody meant to publish. CLAUDE.md already says legacy subdomains
 *  redirect; this is what makes that true. */
const CANONICAL_HOST = "bccacademy.io";

export async function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? "localhost:3000";

  // Any *.bccacademy.io that isn't the apex or www is a legacy subdomain:
  // send it to the apex, same path and query, permanently. Preview
  // deployments (*.vercel.app) and localhost are untouched.
  const bareHost = host.split(":")[0].toLowerCase();
  if (
    bareHost.endsWith(`.${CANONICAL_HOST}`) &&
    bareHost !== `www.${CANONICAL_HOST}`
  ) {
    const target = new URL(request.nextUrl);
    target.host = CANONICAL_HOST;
    target.port = "";
    target.protocol = "https:";
    return NextResponse.redirect(target, 308);
  }

  // Temporary: until BGC events roll out on the LXP, the real BGC learn host
  // sends everyone to BGC_LEARN_REDIRECT_URL (Hivebrite). Preview hosts from
  // BGC_EXTRA_HOSTS are excluded. 307 so it stays reversible; unset = off.
  const bgcRedirect = process.env.BGC_LEARN_REDIRECT_URL?.trim();
  if (
    bgcRedirect &&
    bareHost === "learn.wearebgc.org" &&
    request.nextUrl.pathname !== "/api/health"
  ) {
    return NextResponse.redirect(bgcRedirect, 307);
  }

  // BCC has one events list: the Learn page's Live section. /events (any query) goes there,
  // signed in or out. Event detail and register pages are untouched.
  if (
    shouldRedirectEventsToLearn({
      pathname: request.nextUrl.pathname,
      brand: brandForHost(request.headers.get("x-forwarded-host") ?? request.headers.get("host")),
    })
  ) {
    return NextResponse.redirect(new URL(LEARN_LIVE, request.nextUrl.origin), 308);
  }

  const asParam = request.nextUrl.searchParams.get("as");
  const previewOverride =
    asParam && VALID_PREVIEW_SLUGS.has(asParam) ? asParam : null;

  const program = previewOverride
    ? getProgramBySlug(previewOverride)
    : getProgramByDomain(host);

  // Forward the resolved program slug to server components via headers so
  // `getProgram()` (src/lib/programs/server.ts) doesn't have to re-derive it.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-program-slug", program.slug);
  requestHeaders.set("x-pathname", request.nextUrl.pathname);

  // Report-only strict CSP (see src/lib/csp-report-only.ts). Next reads the
  // nonce from the REQUEST's CSP header (report-only counts) and stamps it on
  // framework scripts and <Script>; x-nonce is for hand-written <script> tags.
  // Per the Next docs a nonce forces dynamic rendering, so this makes matched
  // pages render per request. The enforced policy is untouched.
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const strictPolicy = buildStrictScriptPolicy(nonce);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set(CSP_REPORT_ONLY_HEADER, strictPolicy);

  const applyProgramCookies = (res: NextResponse) => {
    res.headers.set(CSP_REPORT_ONLY_HEADER, strictPolicy);
    res.cookies.set("program-slug", program.slug, {
      path: "/",
      httpOnly: false,
      sameSite: "lax",
      secure: true,
    });
    if (previewOverride) {
      res.cookies.set("program-override", previewOverride, {
        path: "/",
        httpOnly: false,
        sameSite: "lax",
        secure: true,
        maxAge: 60 * 60 * 24,
      });
    }
    return res;
  };

  // Skip auth checks if Supabase isn't configured yet
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    return applyProgramCookies(
      NextResponse.next({ request: { headers: requestHeaders } }),
    );
  }

  // Auth check only runs for routes whose redirect rules depend on it:
  // /dashboard/* (kick unauth'd users out) and "/" (kick auth'd users to
  // their dashboard). /library/* needs it too, only to refresh an expired
  // access token: server components cannot write cookies, so without the
  // refresh here a signed-in admin reads as logged out after an hour and the
  // hidden-until-launch gate 404s. Everywhere else, skip the Supabase Auth network
  // round-trip — running it on every marketing page would add ~100–300ms.
  const pathname = request.nextUrl.pathname;
  const needsAuthCheck =
    pathname === "/" ||
    pathname.startsWith("/dashboard") ||
    pathname === "/library" ||
    pathname.startsWith("/library/") ||
    pathname === "/login" ||
    pathname === "/signup";
  if (!needsAuthCheck) {
    return applyProgramCookies(
      NextResponse.next({ request: { headers: requestHeaders } }),
    );
  }

  let supabaseResponse = NextResponse.next({
    request: { headers: requestHeaders },
  });
  const domain = authCookieDomain(host);

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          // requestHeaders is a copy taken before this point, so request.cookies.set alone never
          // reaches the page. Forward the refreshed cookie, or the page re-uses the rotated-out
          // refresh token and reads the signed-in admin as logged out (404 on /library).
          requestHeaders.set("cookie", request.cookies.toString());
          supabaseResponse = NextResponse.next({
            request: { headers: requestHeaders },
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(
              name,
              value,
              domain ? { ...options, domain } : options
            )
          );
          // Before this fix the browser client wrote host-only auth cookies
          // (no domain) while the server wrote `.bccacademy.io` ones. Every
          // signed-in browser still carries the stale host-only copy, and the
          // browser sends both — Next's RequestCookies keeps only the first,
          // so the old one can shadow the fresh session forever. Expire it.
          //
          // Only here, inside setAll, where we have just written the domain
          // cookie with a current value: purging outside this block could drop
          // the only valid session a pre-fix browser holds.
          //
          // Must use headers.append, NOT supabaseResponse.cookies.set —
          // ResponseCookies is keyed by name, so a second set() with the same
          // name REPLACES the one above and would sign everyone out.
          if (domain) {
            cookiesToSet.forEach(({ name }) => {
              supabaseResponse.headers.append(
                "set-cookie",
                `${name}=; Path=/; Max-Age=0; SameSite=Lax; Secure`
              );
            });
          }
        },
      },
    }
  );

  // getClaims verifies the ES256 access token against the project's JWKS,
  // which auth-js caches in memory, so a warm instance authenticates the
  // request without a round trip. getUser() asked Supabase Auth over the
  // network on EVERY /dashboard request, serially, before any page code ran.
  // An expired token still refreshes here exactly as before.
  const { data: claims } = await supabase.auth.getClaims();
  const user = claims?.claims.sub ? { id: claims.claims.sub } : null;

  // BCC has no Library index page: /dashboard is the signed-in learner home and carries the series
  // grid; signed-out visitors browse the Learn page's On-demand section. Series and episode pages
  // (/library/<series>...) are untouched. 307 when signed in (it depends on the session), 308 when not.
  if (
    shouldRedirectLibraryToLearn({
      pathname,
      brand: brandForHost(request.headers.get("x-forwarded-host") ?? request.headers.get("host")),
    })
  ) {
    return applyProgramCookies(
      user
        ? NextResponse.redirect(new URL("/dashboard", request.nextUrl.origin), 307)
        : NextResponse.redirect(new URL(LEARN_ON_DEMAND, request.nextUrl.origin), 308),
    );
  }

  // If not authenticated and trying to access dashboard, send them to log in
  // and carry the destination in ?next= so the auth callback lands them exactly
  // where the link pointed. Any emailed dashboard link (a session page, the
  // participation agreement, an apply route) has to survive the sign-in round
  // trip — dropping it stranded students on the marketing homepage.
  if (!user && request.nextUrl.pathname.startsWith("/dashboard")) {
    const url = request.nextUrl.clone();
    const next = safeNextPath(pathname);
    url.pathname = next ? "/login" : "/";
    url.search = "";
    if (next) url.searchParams.set("next", next);
    return applyProgramCookies(NextResponse.redirect(url));
  }

  // On BCC hosts a signed-in visitor never sees the sign-in form: /login and /signup (and the event register
  // links that point at them) send them straight to ?next= when it is a safe same-site path, else
  // to their dashboard. Skipped for ?error= and ?code= so a failed or in-flight link exchange can
  // still show its message instead of looping.
  if (
    user &&
    (pathname === "/login" || pathname === "/signup") &&
    brandForHost(request.headers.get("x-forwarded-host") ?? request.headers.get("host")) === "bcc" &&
    !request.nextUrl.searchParams.has("error") &&
    !request.nextUrl.searchParams.has("code")
  ) {
    const url = request.nextUrl.clone();
    const next = safeNextPath(request.nextUrl.searchParams.get("next"), "bcc");
    const target = new URL(next ?? "/dashboard", request.nextUrl.origin);
    url.pathname = target.pathname;
    url.search = target.search;
    return applyProgramCookies(NextResponse.redirect(url));
  }

  // Staff home IS the admin panel. Decide it HERE, in the proxy, so an
  // admin/instructor never renders the learner /dashboard and flashes its
  // skeleton before bouncing to /dashboard/admin (two stacked skeletons read
  // as broken). Scoped to the bare home entry points ("/" or /dashboard) so
  // the role lookup isn't on every /dashboard/* request. Skipped while
  // previewing-as-student, where a super-admin views the learner side on
  // purpose — the same gate the page uses.
  const previewingAsStudent =
    (request.cookies.get("preview-as-student")?.value ?? "").length > 0;
  const isHomeEntry =
    request.nextUrl.pathname === "/dashboard" || request.nextUrl.pathname === "/";
  // On BCC hosts admin is a mode: /dashboard (My Courses) stays the learner page for admins too.
  const bccLearnHost =
    brandForHost(request.headers.get("x-forwarded-host") ?? request.headers.get("host")) === "bcc" &&
    request.nextUrl.pathname === "/dashboard";
  if (user && !previewOverride && !previewingAsStudent && isHomeEntry && !bccLearnHost) {
    const { data: me } = await supabase
      .from("students")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();
    // An admin who is taking a course that hasn't ended (Field Ready staff
    // cohort), or finishing sign-up (?setup=1), goes through the dashboard
    // page instead: it enrolls them and lands them on the course they're
    // taking, and still sends everyone else to the admin panel. Same rule as
    // runningLearnerCourse: a course they teach, or one that's over, doesn't
    // count, so an old enrollment no longer costs a learner render first.
    let takesACourse = request.nextUrl.searchParams.has("setup");
    if (!takesACourse && canAccessAdminPanel((me?.role as string | undefined) ?? "")) {
      const [{ data: enr }, { data: teach }] = await Promise.all([
        supabase.from("student_tracks").select("track_slug").eq("student_id", user.id),
        supabase.from("instructor_tracks").select("track_slug").eq("student_id", user.id),
      ]);
      const teaching = new Set((teach ?? []).map((r) => r.track_slug as string));
      const slugs = (enr ?? [])
        .map((r) => r.track_slug as string)
        .filter((s) => !teaching.has(s));
      if (slugs.length > 0) {
        const { data: courses } = await supabase
          .from("track_overrides")
          .select("start_date, total_weeks")
          .in("track_slug", slugs);
        takesACourse = (courses ?? []).some((c) => courseNotOver(c));
      }
    }
    if (!takesACourse && canAccessAdminPanel((me?.role as string | undefined) ?? "")) {
      const url = request.nextUrl.clone();
      url.pathname = "/dashboard/admin";
      url.search = "";
      return applyProgramCookies(NextResponse.redirect(url));
    }
  }

  // Redirect authenticated users from "/" to their dashboard — including the
  // apex (bccacademy.io). The apex used to keep signed-in users on the public
  // homepage, which greets them with a login panel and reads exactly like
  // being logged out; a student typing the bare domain should land back in
  // their course. Logged-out visitors still get the homepage.
  if (user && request.nextUrl.pathname === "/" && !previewOverride) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return applyProgramCookies(NextResponse.redirect(url));
  }

  // BCC's front door: a signed-out visit to "/" on learn.wearebcc.org is served the public Learn
  // page (live sessions, then video series). A rewrite, so the URL stays "/".
  if (
    shouldServeLearnAtRoot({
      pathname: request.nextUrl.pathname,
      brand: brandForHost(request.headers.get("x-forwarded-host") ?? request.headers.get("host")),
      signedIn: Boolean(user),
      previewOverride: Boolean(previewOverride),
    })
  ) {
    requestHeaders.set("x-pathname", "/learn");
    const url = request.nextUrl.clone();
    url.pathname = "/learn";
    return applyProgramCookies(NextResponse.rewrite(url, { request: { headers: requestHeaders } }));
  }

  // BGC's front door: a logged-out visit to "/" on learn.wearebgc.org is served
  // the events directory. A rewrite, not a redirect, so the URL stays clean.
  if (
    shouldServeEventsAtRoot({
      pathname: request.nextUrl.pathname,
      programSlug: program.slug,
      brand: brandForHost(request.headers.get("x-forwarded-host") ?? request.headers.get("host")),
      signedIn: Boolean(user),
      previewOverride: Boolean(previewOverride),
    })
  ) {
    requestHeaders.set("x-pathname", "/events");
    const url = request.nextUrl.clone();
    url.pathname = "/events";
    return applyProgramCookies(
      NextResponse.rewrite(url, { request: { headers: requestHeaders } }),
    );
  }

  return applyProgramCookies(supabaseResponse);
}

export const config = {
  // Run on every route except Next.js internals and static asset files, so
  // program cookies (x-program-slug etc.) are applied across the whole site.
  // The auth-redirect branches at the bottom of `proxy()` are guarded by
  // explicit path checks, and the Supabase auth round-trip is short-circuited
  // for routes that don't need it, so the broad matcher adds no auth latency.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon|robots.txt|sitemap.xml|.*\\.[\\w]+$).*)",
  ],
};
