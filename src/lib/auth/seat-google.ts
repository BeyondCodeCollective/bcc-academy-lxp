/**
 * Helpers for the free-seat form's Google round trip.
 */

/** Where Google sends the learner back to: a landing page path like /bcc/slug or /program/slug, never a full URL. */
export function seatReturnPath(raw: string | null | undefined): string {
  if (raw && /^\/[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)?$/.test(raw)) return raw;
  return "/";
}

/** The Supabase redirect for the seat form: this host's /auth/callback/seat, carrying the page and the chosen date. */
export function seatRedirectTo(origin: string, returnPath: string, sessionId: string | null): string {
  const url = new URL("/auth/callback/seat", origin);
  url.searchParams.set("return", returnPath);
  if (sessionId) url.searchParams.set("session", sessionId);
  return url.toString();
}

/** Google gives given_name/family_name; fall back to splitting the full name. */
export function splitGoogleName(meta: Record<string, unknown>): { first: string; last: string } {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const first = str(meta.given_name);
  const last = str(meta.family_name);
  if (first || last) return { first, last };
  const parts = (str(meta.full_name) || str(meta.name)).split(/\s+/).filter(Boolean);
  return { first: parts[0] ?? "", last: parts.slice(1).join(" ") };
}
