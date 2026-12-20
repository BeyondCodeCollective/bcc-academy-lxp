import { EVENTS_ENTRYWAY_BRANDS } from "./brand";
import type { Org } from "./org";

/**
 * Programs whose logged-out front door is the public events directory instead
 * of the marketing homepage. BGC's learn.wearebgc.org opens on /events.
 */
const EVENTS_ENTRYWAY_PROGRAMS = new Set(["bgc"]);

/**
 * True when a request for `/` should be served the events directory.
 * Logged-out only (signed-in learners keep going to their dashboard), and never
 * while a `?as=` preview override is active, so reviewers can still reach the
 * normal homepage. Pure so the proxy decision is unit-testable.
 */
export function shouldServeEventsAtRoot(input: {
  pathname: string;
  programSlug: string;
  /** Brand of the request host (learn.wearebcc.org => "bcc"), null on any other host. */
  brand?: Org | null;
  signedIn: boolean;
  previewOverride: boolean;
}): boolean {
  return (
    input.pathname === "/" &&
    !input.signedIn &&
    !input.previewOverride &&
    (EVENTS_ENTRYWAY_PROGRAMS.has(input.programSlug) ||
      (input.brand != null && EVENTS_ENTRYWAY_BRANDS.has(input.brand)))
  );
}

/**
 * True when a signed-out request for exactly `/` on the BCC host should be sent
 * to the public Learn page (a rewrite to /learn). Path-exact, so /login, /signup,
 * /events and event pages never bounce through here; signed-in visitors and
 * `?as=` previews are untouched.
 */
export function shouldServeLearnAtRoot(input: {
  pathname: string;
  brand?: Org | null;
  signedIn: boolean;
  previewOverride: boolean;
}): boolean {
  return input.pathname === "/" && input.brand === "bcc" && !input.signedIn && !input.previewOverride;
}

/**
 * True when a request for the Library index (`/library`) on the BCC host should go to the Learn
 * page's On-demand section, signed in or out. Path-exact: series and episode pages stay here.
 */
export function shouldRedirectLibraryToLearn(input: { pathname: string; brand?: Org | null }): boolean {
  return input.brand === "bcc" && (input.pathname === "/library" || input.pathname === "/library/");
}

/**
 * True when a request for the events list (`/events`, any query) on the BCC host should go to the
 * Learn page's Live section, whether signed in or out. Path-exact: event detail and register pages
 * stay here. Other hosts keep their own list.
 */
export function shouldRedirectEventsToLearn(input: { pathname: string; brand?: Org | null }): boolean {
  return input.brand === "bcc" && (input.pathname === "/events" || input.pathname === "/events/");
}
