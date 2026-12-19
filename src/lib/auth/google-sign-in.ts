import { safeNextPath } from "@/lib/auth/next-path";

/**
 * Google sign-in is shown only when GOOGLE_SIGN_IN_ENABLED=true. The flag is read on
 * the server at render time, so the button stays hidden until the Google client is
 * configured in Supabase and the flag is switched on.
 */
export function isGoogleSignInEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.GOOGLE_SIGN_IN_ENABLED?.trim().toLowerCase() === "true";
}

/** Shown on the sign-in page when Google consent was cancelled, blocked or failed. */
export const GOOGLE_SIGN_IN_ERROR = "Google sign-in didn't finish. Try again, or use the email link below.";

/**
 * Where Google sends the learner back to: this host's /auth/callback, the same route
 * the magic link uses, so student lookup, intake redirects and staff routing are shared.
 * `next` is kept only when it is a safe in-app path.
 */
export function googleRedirectTo(origin: string, next: string | null | undefined): string {
  const url = new URL("/auth/callback", origin);
  const safe = safeNextPath(next);
  if (safe) url.searchParams.set("next", safe);
  return url.toString();
}
