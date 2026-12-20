import type { Org } from "@/lib/programs/org";

/**
 * Validate a `?next=` destination before we redirect a user to it after login.
 *
 * `next` arrives from the URL, so it is attacker-controlled: without a check it
 * is an open redirect ("?next=https://evil.example", or the protocol-relative
 * "?next=//evil.example"). We only ever want to send someone back to a page
 * inside the learner dashboard, so require exactly that.
 *
 * Returns the path when it is safe to redirect to, else null.
 */
const EVENT_PAGE_RE = /^\/events(\/[a-z0-9][a-z0-9-]*)?$/;
// The Library home, a series or a video page: the sign-in that starts at "Sign up to watch" lands back on it.
const LIBRARY_PAGE_RE = /^\/library(\/[A-Za-z0-9][A-Za-z0-9_-]*){0,2}$/;

export function safeNextPath(next: string | null | undefined, brand?: Org | null): string | null {
  if (!next) return null;
  // BCC retired the Library index (it redirects to the Learn page): a bare /library means "home" there.
  if (brand === "bcc" && (next === "/library" || next === "/library/")) return null;
  // Must be a same-origin absolute path into the dashboard...
  // The events list and an event page are also allowed: the sign-in email sent after registering lands
  // on the event itself, which shows the registrant their join link.
  if (!next.startsWith("/dashboard") && !EVENT_PAGE_RE.test(next) && !LIBRARY_PAGE_RE.test(next)) return null;
  // ...and not a protocol-relative URL ("//host"), nor the backslash variant
  // some browsers normalize into one ("/\host").
  if (next.startsWith("//") || next.startsWith("/\\")) return null;
  // Reject whitespace and control characters, which can split a redirect
  // header. A literal hyphen stays legal: "/dashboard/track/comptia-security".
  for (const ch of next) {
    const code = ch.charCodeAt(0);
    if (code <= 0x20 || code === 0x7f) return null;
  }
  return next;
}
