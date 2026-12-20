import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { StaffWelcomeView } from "@/components/welcome-view";
import { getSessionContext } from "@/lib/auth/session";
import { isStaffEmail } from "@/lib/auth/admins";
import { safeNextPath } from "@/lib/auth/next-path";
import { staffWelcomePath } from "@/lib/auth/staff-welcome";
import { brandForHeaders } from "@/lib/programs/brand";
import { canSeeLibrary } from "@/lib/library/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "Welcome | Beyond Code Collective" };

// One-time landing for a staff-domain email whose account was just auto-created
// by the auth callback. Same BCC skin as /events and /library so the sign-up
// flow never shows a second look, and the button returns to where they started.
export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const brand = brandForHeaders(await headers());
  const safeNext = safeNextPath(next, brand);
  if (brand === "bgc") redirect(staffWelcomePath("bgc", safeNext));

  const ctx = await getSessionContext();
  if (!ctx) redirect("/login");
  const email = ctx.student?.email ?? ctx.userEmail;
  if (!email || !isStaffEmail(email)) redirect("/dashboard");

  return <StaffWelcomeView email={email} target={safeNext ?? "/dashboard"} library={await canSeeLibrary()} />;
}
