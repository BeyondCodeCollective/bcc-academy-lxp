import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { createServiceClient } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/auth/session";
import { isPreviewingAsStudent } from "@/lib/auth/preview-mode";
import { canManageStudents } from "@/lib/roles";
import { PageHeader } from "@/components/page-header";
import { getApplicationBySlug, isAccepting, rowToSubmission } from "@/lib/applications";
import { ManageMenu } from "../../manage-menu";
import { requireManager, allowedProgramIdsForActor } from "../../actions-shared";
import { ReviewQueue } from "./review-queue";
import { buttonClass } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ApplicationReviewPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/");
  if (!canManageStudents(ctx.student?.role ?? "")) redirect("/dashboard/admin?notice=no-access");
  // Layout and page render concurrently; the require* call below throws while
  // previewing. Redirect first so the refusal is a clean redirect, not a render error.
  if (await isPreviewingAsStudent(ctx.student?.role ?? "")) redirect("/dashboard");

  const { slug } = await params;
  const app = await getApplicationBySlug(slug);
  if (!app) notFound();
  // Another program's application (or one filed under no program) is not
  // theirs to read — a direct URL 404s, same as landing pages.
  const allowedIds = allowedProgramIdsForActor(await requireManager());
  if (allowedIds && (!app.programId || !allowedIds.includes(app.programId))) notFound();

  const svc = createServiceClient();
  const { data } = await svc
    .from("application_submissions")
    .select("*")
    .eq("application_id", app.id)
    .order("created_at", { ascending: false });
  const submissions = ((data as Record<string, unknown>[]) ?? []).map(rowToSubmission);

  return (
    <div className="mx-auto w-full max-w-4xl px-4 sm:px-5 py-8 space-y-6">
      <PageHeader
        title={app.title}
        subtitle={`${submissions.length} submission${submissions.length === 1 ? "" : "s"} · ${
          isAccepting(app) ? "accepting applications" : "closed"
        } · /apply/${app.slug}${app.trackSlug ? ` · accepting allowlists for ${app.trackSlug} and emails the join link` : " · no course linked — accepting emails the applicant but can't allowlist"}`}
        noWrap
        actions={
          <div className="flex items-center gap-2">
            <Link href={`/dashboard/admin/applications/${app.slug}/edit`} className={buttonClass("secondary", "sm")}>
              Edit
            </Link>
            <ManageMenu />
          </div>
        }
      />
      <ReviewQueue
        slug={app.slug}
        open={app.open}
        accepting={isAccepting(app)}
        questions={app.questions}
        submissions={submissions}
      />
    </div>
  );
}
