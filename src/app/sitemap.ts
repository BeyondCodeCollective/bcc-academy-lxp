import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { brandForHeaders } from "@/lib/programs/brand";
import { siteMetaFor, sitemapPathsFor } from "@/lib/site-meta";

// Per host: each brand's learn.* front door lists only its own origin and pages.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const brand = brandForHeaders(await headers());
  const { origin } = siteMetaFor(brand);
  const now = new Date();
  return sitemapPathsFor(brand).map(({ path, changeFrequency, priority }) => ({
    url: `${origin}${path}`,
    lastModified: now,
    changeFrequency,
    priority,
  }));
}
