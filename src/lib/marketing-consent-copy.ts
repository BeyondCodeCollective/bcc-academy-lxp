import type { Org } from "@/lib/programs/org";

/** Brand-correct copy. Each brand names only itself, never the other. */
export const MARKETING_CONSENT_COPY: Record<Org, { label: string; guardianLabel: string }> = {
  bcc: {
    label: "Send me news and opportunities from Beyond Code Collective",
    guardianLabel: "I am a parent or guardian and agree to these messages for the person signing up",
  },
  bgc: {
    label: "Send me news and opportunities from Black Girls Code",
    guardianLabel: "I am a parent or guardian and agree to these messages for the person signing up",
  },
};
