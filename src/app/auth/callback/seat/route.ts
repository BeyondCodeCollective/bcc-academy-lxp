import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { enrollInCourse } from "@/app/bcc/[slug]/enroll-action";
import { seatReturnPath, splitGoogleName } from "@/lib/auth/seat-google";
import { authCookieDomain } from "@/lib/supabase/cookie-domain";

/**
 * Google's return trip for the free-seat form. It only proves who owns the
 * inbox: the code is exchanged for a verified email and name, the seat is saved
 * through the same action the email box uses, and no session is kept. Nobody is
 * signed in, so the allowlist gate on the normal sign-in callback never runs and
 * the confirmation email carries the usual way into the portal.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const back = seatReturnPath(searchParams.get("return"));
  const fail = (reason: string) => {
    const url = new URL(back, origin);
    url.searchParams.set("seat_error", reason);
    url.hash = "signup";
    return NextResponse.redirect(url);
  };

  const code = searchParams.get("code");
  if (!code) return fail("google");

  const cookieStore = await cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} },
  });
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  const user = data?.user;
  const email = user?.email?.toLowerCase();
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  // Only a Google-verified address counts as proof of the inbox.
  if (error || !user || !email || meta.email_verified === false) return fail("google");

  const { first, last } = splitGoogleName(meta);
  const result = await enrollInCourse({
    slug: back.split("/").pop() ?? "",
    firstName: first,
    lastName: last,
    email,
    sessionId: searchParams.get("session"),
  });

  const url = new URL(back, origin);
  if (!result.ok) {
    url.searchParams.set("seat_error", "save");
    url.searchParams.set("seat_msg", result.error.slice(0, 120));
  } else if (result.signupId) {
    url.searchParams.set("seat", result.signupId);
    url.searchParams.set("seat_email", email);
  }
  url.hash = "signup";
  const res = NextResponse.redirect(url);
  // The PKCE verifier is spent; leave nothing auth-shaped behind.
  const domain = authCookieDomain(request.headers.get("host"));
  for (const c of cookieStore.getAll()) {
    if (c.name.includes("code-verifier")) {
      res.cookies.set(c.name, "", { path: "/", maxAge: 0, ...(domain ? { domain } : {}) });
    }
  }
  return res;
}
