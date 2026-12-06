import { redirect } from "next/navigation";

// The standalone allowlist surface was merged into the People tab. Redirect in
// one hop (preserving ?track) so old links/bookmarks keep working. The actions
// in this folder are still used by the People hub.
export default async function AllowlistRedirect({
  searchParams,
}: {
  searchParams: Promise<{ track?: string }>;
}) {
  const { track } = await searchParams;
  redirect(
    track
      ? `/dashboard/admin?tab=${encodeURIComponent(track)}&view=students`
      : "/dashboard/admin?tab=students",
  );
}
