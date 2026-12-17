// Per-brand site metadata (title, social card copy, sitemap entries). The brand
// comes from the request host (brandForHost); hosts that are not a brand front
// door (apex, previews, localhost) keep the original BCC Academy metadata.

import { BRAND_ORIGINS } from "@/lib/programs/brand";
import type { Org } from "@/lib/programs/org";

export type SiteMeta = {
  /** Origin the page is served from; sitemap and canonical URLs use it. */
  origin: string;
  title: string;
  shortTitle: string;
  description: string;
  shortDescription: string;
  siteName: string;
  /** Alt text for the social card image. */
  imageAlt: string;
  /** Title template for pages that set their own title; null keeps each page's own wording. */
  titleTemplate: string | null;
};

const BCC_APEX: SiteMeta = {
  origin: "https://bccacademy.io",
  title: "Beyond Code Collective — Where everyone builds together",
  shortTitle: "Beyond Code Collective",
  description:
    "A community-based learning and workforce ecosystem giving people lifelong access to the skills, relationships, and pathways shaping the future of work. Ages 7 to 77. By us, for everyone.",
  shortDescription: "A community-based learning and workforce ecosystem for ages 7 to 77. Where everyone builds together.",
  siteName: "BCC Academy",
  imageAlt: "Beyond Code Collective: Where everyone builds together",
  titleTemplate: null,
};

const BGC: SiteMeta = {
  origin: BRAND_ORIGINS.bgc,
  title: "Black Girls Code · Learn",
  shortTitle: "Black Girls Code",
  description: "Workshops, webinars, and meetups for girls who want to build with technology.",
  shortDescription: "Workshops, webinars, and meetups for girls who want to build with technology.",
  siteName: "Black Girls Code",
  imageAlt: "Black Girls Code: Girls who build with technology",
  titleTemplate: "%s · Black Girls Code",
};

/** BCC on its own learn host: the Beyond Code Collective name only, never BCC Academy. */
const BCC_LEARN: SiteMeta = {
  ...BCC_APEX,
  origin: BRAND_ORIGINS.bcc,
  title: "Learn | Beyond Code Collective",
  siteName: "Beyond Code Collective",
  titleTemplate: null,
};

export function siteMetaFor(brand: Org | null): SiteMeta {
  if (brand === "bgc") return BGC;
  if (brand === "bcc") return BCC_LEARN;
  return BCC_APEX;
}

/** Public, indexable paths per host. Apex keeps its original list. */
export function sitemapPathsFor(brand: Org | null): { path: string; changeFrequency: "weekly" | "monthly" | "yearly"; priority: number }[] {
  if (brand === null) {
    return [
      { path: "", changeFrequency: "weekly", priority: 1 },
      { path: "/login", changeFrequency: "monthly", priority: 0.8 },
      { path: "/apply/security-plus", changeFrequency: "weekly", priority: 0.8 },
      { path: "/apply/home-for-summer", changeFrequency: "weekly", priority: 0.8 },
      { path: "/privacy", changeFrequency: "yearly", priority: 0.3 },
      { path: "/terms", changeFrequency: "yearly", priority: 0.3 },
      { path: "/platform-brief", changeFrequency: "monthly", priority: 0.5 },
    ];
  }
  const shared = [
    { path: "/events", changeFrequency: "weekly" as const, priority: 1 },
    { path: "/login", changeFrequency: "monthly" as const, priority: 0.6 },
    { path: "/privacy", changeFrequency: "yearly" as const, priority: 0.3 },
    { path: "/terms", changeFrequency: "yearly" as const, priority: 0.3 },
  ];
  // BCC's apply pages are BCC-only (they 404 on the BGC host), so only BCC lists them.
  return brand === "bcc"
    ? [
        { path: "", changeFrequency: "weekly", priority: 1 },
        ...shared,
        { path: "/apply/security-plus", changeFrequency: "weekly", priority: 0.8 },
        { path: "/apply/home-for-summer", changeFrequency: "weekly", priority: 0.8 },
      ]
    : shared;
}

/**
 * Page-level title for a page that names the organization. BGC hosts return the bare
 * page name because the root layout's `titleTemplate` already appends "· Black Girls
 * Code"; adding it here too doubled the suffix. Other hosts have no template, so they
 * keep the page's own organization wording (`fallbackOrg`).
 */
export function pageTitleFor(brand: Org | null, page: string, fallbackOrg: string): string {
  return siteMetaFor(brand).titleTemplate ? page : `${page} · ${fallbackOrg}`;
}
