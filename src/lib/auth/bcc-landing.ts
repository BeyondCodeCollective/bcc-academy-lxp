import { isLibraryLaunched } from "@/lib/library/access";

// Where a visitor on a BCC host lands after signing up or in when no page sent them:
// the Library once it is live, else the events list. Never the dashboard, so a brand-new
// learner stays on the wearebcc.org look from the page they started on to the page they land on.
export function bccDefaultLanding(env: Record<string, string | undefined> = process.env): string {
  return isLibraryLaunched(env) ? "/library" : "/events";
}
