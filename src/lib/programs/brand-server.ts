import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { createServiceClient } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/auth/session";
import { isMasterEmail } from "@/lib/auth/admins";
import { brandForHeaders, confinedBrand, filterToBrandSlugs, programInBrand, programSlugsForBrand, slugVisibleInBrand } from "./brand";
import type { Org } from "./org";

/** Brand the current viewer is confined to (null on the apex, previews, or for a master user). */
export const getViewerBrand = cache(async (): Promise<Org | null> => {
  const hostBrand = brandForHeaders(await headers());
  if (!hostBrand) return null;
  const ctx = await getSessionContext().catch(() => null);
  return confinedBrand(hostBrand, isMasterEmail(ctx?.student?.email ?? ctx?.userEmail));
});

/** Slugs the current viewer may see, or null when unconfined. Cached per request. */
export const getViewerBrandSlugs = cache(async (): Promise<Set<string> | null> => {
  const brand = await getViewerBrand();
  return brand ? programSlugsForBrand(createServiceClient(), brand) : null;
});

/** Narrow a program list to the viewer's brand. */
export async function filterProgramsForViewer<T extends { slug: string }>(items: T[]): Promise<T[]> {
  return filterToBrandSlugs(items, await getViewerBrandSlugs());
}

/** Host-only brand scope for public pages (no session read, no master exemption). */
export const getHostBrandSlugs = cache(async (): Promise<Set<string> | null> => {
  const brand = brandForHeaders(await headers());
  return brand ? programSlugsForBrand(createServiceClient(), brand) : null;
});

/** 404 unless content owned by this program slug (null = platform-level, treated as BCC) may show on this host. */
export async function requireProgramInHostBrand(programSlug: string | null | undefined): Promise<void> {
  const brand = brandForHeaders(await headers());
  if (!slugVisibleInBrand(programSlug, await getHostBrandSlugs(), brand)) notFound();
}

/** 404 unless a program of this org may show on this host (static pages with a fixed owner). */
export async function requireOrgInHostBrand(org: Org): Promise<void> {
  if (!programInBrand(org, brandForHeaders(await headers()))) notFound();
}

/** Same as requireProgramInHostBrand, for content that stores a program id (null = platform-level). */
export async function requireProgramIdInHostBrand(programId: string | null | undefined): Promise<void> {
  if (!brandForHeaders(await headers())) return;
  let slug: string | null = null;
  if (programId) {
    const { data } = await createServiceClient().from("programs").select("slug").eq("id", programId).maybeSingle();
    slug = (data as { slug: string } | null)?.slug ?? "__missing__";
  }
  await requireProgramInHostBrand(slug);
}
