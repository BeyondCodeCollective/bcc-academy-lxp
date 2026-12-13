// Brand-aware pieces of learner email: from-name, header logo and footer.
// Keyed on programs.org so BGC learners never get BCC's footer. The sending
// domain stays the one verified in Resend; only the display name changes.

import type { Org } from "@/lib/programs/org";

export type EmailBrand = {
  org: Org;
  /** Display name used in the From header. */
  fromName: string;
  /** Organization name in the footer and logo alt text. */
  orgName: string;
  /** One-sentence description in the footer. */
  blurb: string;
  siteUrl: string;
  siteLabel: string;
  /** Absolute PNG path under the public origin, or null for a text-only header. */
  logoPath: string | null;
};

const EMAIL_BRANDS: Record<Org, EmailBrand> = {
  bcc: {
    org: "bcc",
    fromName: "BCC Academy",
    orgName: "Beyond Code Collective",
    blurb:
      "is a place-based nonprofit bringing families, working adults, and community leaders into direct relationship with AI and emerging tech, at any age and any starting point.",
    siteUrl: "https://www.wearebcc.org",
    siteLabel: "wearebcc.org",
    logoPath: "/images/bcc/bcc-logo-email.png",
  },
  bgc: {
    org: "bgc",
    fromName: "Black Girls Code",
    orgName: "Black Girls Code",
    blurb:
      "empowers girls of color to become innovators in technology.",
    siteUrl: "https://www.wearebgc.org",
    siteLabel: "wearebgc.org",
    // No email-safe PNG of the BGC mark exists yet (SVG is stripped by many clients).
    logoPath: null,
  },
};

/** Unknown or missing org falls back to BCC, matching the programs.org default. */
export function emailBrandFor(org: Org | null | undefined): EmailBrand {
  return (org && EMAIL_BRANDS[org]) || EMAIL_BRANDS.bcc;
}

/** Swaps the display name of a `Name <addr>` From value, keeping the verified address. */
export function fromAddressFor(base: string, org: Org | null | undefined): string {
  const brand = emailBrandFor(org);
  const m = base.match(/<([^>]+)>/);
  const addr = m ? m[1] : base.trim();
  return `${brand.fromName} <${addr}>`;
}
