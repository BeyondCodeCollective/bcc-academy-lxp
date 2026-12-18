import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session";
import { canManageStudents } from "@/lib/roles";
import { createServiceClient } from "@/lib/supabase/server";
import { requireOrgInHostBrand } from "@/lib/programs/brand-server";
import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/ui";
import { ManageMenu } from "../manage-menu";

export const dynamic = "force-dynamic";

type Row = {
  id: string; created_at: string; name: string; app_name: string; episode: string;
  github_url: string | null; recording_url: string | null; recording_path: string | null; screenshot_paths: string[] | null;
  under_18: boolean; consent_feature: boolean; status: string;
};

function included(r: Row): string {
  return [
    r.github_url ? "Code" : null,
    r.recording_url || r.recording_path ? "Recording" : null,
    (r.screenshot_paths?.length ?? 0) > 0 ? "Screenshots" : null,
  ].filter(Boolean).join(", ") || "None";
}

// Code Along app submissions, newest first. Admins only. Each row opens the detail view.
export default async function CodeAlongSubmissionsPage() {
  await requireOrgInHostBrand("bcc");
  const ctx = await getSessionContext();
  if (!ctx) redirect("/");
  if (!canManageStudents(ctx.student?.role ?? "")) redirect("/dashboard/admin?notice=no-access");

  const { data } = await createServiceClient()
    .from("code_along_submissions")
    .select("id, created_at, name, app_name, episode, github_url, recording_url, recording_path, screenshot_paths, under_18, consent_feature, status")
    .order("created_at", { ascending: false })
    .limit(200);
  const rows = (data ?? []) as Row[];

  return (
    <div className="mx-auto w-full max-w-5xl px-4 sm:px-5 py-8 space-y-6">
      <PageHeader
        title="Code Along submissions"
        subtitle={`${rows.length} submission${rows.length === 1 ? "" : "s"}, newest first`}
        noWrap
        actions={<ManageMenu />}
      />
      {rows.length === 0 ? (
        <p className="rounded-lg border border-rule bg-paper-tint-soft px-4 py-8 text-center text-sm text-ink-soft">
          Nothing yet. Submissions from /code-along/submit show up here.
        </p>
      ) : (
        <DataTable columns={["Name", "App", "Episode", "Included", "Under 18", "Consent", "Status"]}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="px-4 py-3"><Link href={`/dashboard/admin/code-along-submissions/${r.id}`} className="font-medium underline">{r.name}</Link>
                <div className="text-xs text-ink-faint">{new Date(r.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</div></td>
              <td className="px-4 py-3">{r.app_name}</td>
              <td className="px-4 py-3">{r.episode}</td>
              <td className="px-4 py-3">{included(r)}</td>
              <td className="px-4 py-3">{r.under_18 ? "Yes" : "No"}</td>
              <td className="px-4 py-3">{r.consent_feature ? "Yes" : "No"}</td>
              <td className="px-4 py-3 capitalize">{r.status}</td>
            </tr>
          ))}
        </DataTable>
      )}
    </div>
  );
}
