import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session";
import { isMasterEmail, isPrivilegedEmail } from "@/lib/auth/admins";
import { brandForHeaders } from "@/lib/programs/brand";

// The Library is hidden until Fonz demos it. Launch is one switch: set LIBRARY_LAUNCHED=true
// in the Vercel environment (see docs/library.md). Until then only admins can see the tab or
// open /library routes; everyone else gets a 404.

export function isLibraryLaunched(env: Record<string, string | undefined> = process.env): boolean {
  return env.LIBRARY_LAUNCHED?.trim().toLowerCase() === "true";
}

export function isAdminRole(role: string | null | undefined, email: string | null | undefined): boolean {
  if (role === "admin" || role === "super_admin") return true;
  return Boolean(email && (isMasterEmail(email) || isPrivilegedEmail(email)));
}

/** True when the current visitor may see the Library: everyone once launched, else admins only. */
export async function canSeeLibrary(): Promise<boolean> {
  // BCC only. learn.wearebgc.org never shows it, launched or not.
  if (brandForHeaders(await headers()) === "bgc") return false;
  if (isLibraryLaunched()) return true;
  const ctx = await getSessionContext();
  return Boolean(ctx && isAdminRole(ctx.student?.role, ctx.userEmail));
}

export async function requireLibrary(): Promise<void> {
  if (!(await canSeeLibrary())) notFound();
}
