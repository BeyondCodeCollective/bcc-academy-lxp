import type { Org } from "@/lib/programs/org";

// The page a brand-new staff account sees once, right after sign-up.
// BCC hosts get the BCC-skinned /welcome; the BGC host keeps its original
// dashboard-shell page so its behavior does not change.
export function staffWelcomePath(brand: Org | null, next: string | null): string {
  const base = brand === "bgc" ? "/dashboard/staff-welcome" : "/welcome";
  return next ? `${base}?next=${encodeURIComponent(next)}` : base;
}

/** Button label for where the visitor was headed ("Continue to the Library"). */
export function continueLabel(target: string): string {
  if (target === "/library" || target.startsWith("/library/")) return "Continue to the Library";
  if (target.startsWith("/events/")) return "Continue to the event";
  return target === "/dashboard" ? "Continue to your dashboard" : "Continue";
}

// Where a staffer who expected to see existing courses can ask for help. BCC has
// no support mailbox of its own in this codebase, so the copy points to the
// wearebcc.org contact page instead of inventing an address.
export const BCC_CONTACT_URL = "https://www.wearebcc.org/en/partners#contact";

export const STAFF_WELCOME_COPY = {
  eyebrow: "Staff account",
  heading: "Your staff account is ready",
  created: "We just created a staff account for",
  access: "It gives you access to Lunch & Learns and internal content.",
  existing:
    "If you expected to see courses you teach or take, your existing account may use a different email address. Please don't set up a second one. The BCC team can link them for you.",
  contact: "Contact the BCC team",
} as const;
