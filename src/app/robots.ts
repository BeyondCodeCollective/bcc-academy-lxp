import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { brandForHeaders } from "@/lib/programs/brand";
import { siteMetaFor } from "@/lib/site-meta";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const { origin } = siteMetaFor(brandForHeaders(await headers()));
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/dashboard", "/auth", "/api"],
    },
    sitemap: `${origin}/sitemap.xml`,
  };
}
