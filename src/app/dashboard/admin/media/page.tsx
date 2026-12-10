import Link from "next/link";
import { redirect } from "next/navigation";
import { createServiceClient } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/auth/session";
import { canSwitchPrograms } from "@/lib/roles";
import { PageHeader } from "@/components/page-header";
import { listLibraryPhotosPage, libraryThumbUrl } from "@/lib/media-library";
import { ManageMenu } from "../manage-menu";
import { MediaLibraryClient } from "./media-library-client";

export const dynamic = "force-dynamic";

export default async function MediaLibraryPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/");
  if (!canSwitchPrograms(ctx.student?.role ?? "")) redirect("/dashboard/admin?notice=no-access");

  const { page: rawPage } = await searchParams;
  const { photos, total, page, pages } = await listLibraryPhotosPage(
    createServiceClient(),
    Number(rawPage),
  );

  return (
    <div className="mx-auto w-full max-w-5xl px-4 sm:px-5 py-8 space-y-6">
      <PageHeader
        title="Photo library"
        subtitle="The photo database the course builder picks hero images from automatically — nobody hunts for photos. Pre-seeded from Pexels (scripts/seed-photo-library.mjs tops it up); upload Death to Stock photos to add the brand look. The best match is set when a course and its landing page are created."
        noWrap
        actions={<ManageMenu />}
      />
      <MediaLibraryClient photos={photos.map((p) => ({ ...p, thumbUrl: libraryThumbUrl(p.url) }))} />
      {pages > 1 && (
        <nav className="flex items-center justify-between text-sm text-ink-soft" aria-label="Photo pages">
          {page > 1 ? (
            <Link href={`?page=${page - 1}`} className="underline">Previous</Link>
          ) : (
            <span />
          )}
          <span>
            Page {page} of {pages} · {total} photos
          </span>
          {page < pages ? (
            <Link href={`?page=${page + 1}`} className="underline">Next</Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
