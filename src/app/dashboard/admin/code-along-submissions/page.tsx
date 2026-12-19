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
const PAGE_SIZE = 25;
const STATUS_FILTERS = ["all", "new", "reviewed", "featured"] as const;

/** Search text goes into a PostgREST filter, so drop the characters that carry meaning there. */
function cleanQuery(q: string): string {
  return q.replace(/[%,()*\\:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

export default async function CodeAlongSubmissionsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  await requireOrgInHostBrand("bcc");
  const ctx = await getSessionContext();
  if (!ctx) redirect("/");
  if (!canManageStudents(ctx.student?.role ?? "")) redirect("/dashboard/admin?notice=no-access");

  const sp = await searchParams;
  const q = cleanQuery(sp.q ?? "");
  const status = (STATUS_FILTERS as readonly string[]).includes(sp.status ?? "") ? (sp.status as string) : "all";
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);

  let query = createServiceClient()
    .from("code_along_submissions")
    .select("id, created_at, name, app_name, episode, github_url, recording_url, recording_path, screenshot_paths, under_18, consent_feature, status", { count: "exact" })
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (status !== "all") query = query.eq("status", status);
  if (q) query = query.or(`name.ilike.%${q}%,app_name.ilike.%${q}%,email.ilike.%${q}%`);
  const { data, count } = await query;
  const rows = (data ?? []) as Row[];
  const total = count ?? rows.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (over: { page?: number; status?: string }) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    const st = over.status ?? status;
    if (st !== "all") p.set("status", st);
    if ((over.page ?? 1) > 1) p.set("page", String(over.page));
    const qs = p.toString();
    return `/dashboard/admin/code-along-submissions${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 sm:px-5 py-8 space-y-6">
      <PageHeader
        title="Code Along submissions"
        subtitle={`${total} submission${total === 1 ? "" : "s"}${q || status !== "all" ? " match" : ""}, newest first`}
        noWrap
        actions={<ManageMenu />}
      />
      <form method="get" className="flex flex-wrap items-center gap-3">
        <label className="sr-only" htmlFor="ca-q">Search by name, app or email</label>
        <input id="ca-q" name="q" defaultValue={q} placeholder="Search name, app or email" className="min-h-11 w-full rounded-lg border border-rule bg-white px-3 text-sm sm:w-72" />
        {status !== "all" && <input type="hidden" name="status" value={status} />}
        <button type="submit" className="min-h-11 rounded-lg bg-ink px-4 text-sm text-white">Search</button>
        <nav aria-label="Status" className="flex gap-1 text-sm">
          {STATUS_FILTERS.map((s) => (
            <Link key={s} href={href({ status: s })} aria-current={status === s ? "page" : undefined} className={`rounded-lg px-3 py-2 capitalize ${status === s ? "bg-ink text-white" : "border border-rule text-ink hover:bg-paper-tint-soft"}`}>{s}</Link>
          ))}
        </nav>
      </form>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-rule bg-paper-tint-soft px-4 py-8 text-center text-sm text-ink-soft">
          {q || status !== "all" ? "No submissions match. Try a different search or filter." : "Nothing yet. Submissions from /code-along/submit show up here."}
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
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm">
          {page > 1 ? <Link href={href({ page: page - 1 })} className="underline">Newer</Link> : <span />}
          <span className="text-ink-faint">Page {page} of {pages}</span>
          {page < pages ? <Link href={href({ page: page + 1 })} className="underline">Older</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
