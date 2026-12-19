import { notFound, redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session";
import { canManageStudents } from "@/lib/roles";
import { createServiceClient } from "@/lib/supabase/server";
import { requireOrgInHostBrand } from "@/lib/programs/brand-server";
import { PageHeader } from "@/components/page-header";
import { BackLink } from "@/components/ui";
import { StatusSwitch } from "../status-switch";

export const dynamic = "force-dynamic";

type Sub = {
  id: string; created_at: string; name: string; email: string; under_18: boolean; guardian_email: string | null;
  app_name: string; github_url: string | null; recording_url: string | null; recording_path: string | null;
  screenshot_paths: string[] | null; screenshot_note: string | null; playlist_about: string; episode: string;
  added_text: string; consent_feature: boolean; status: string; zip_code?: string | null; student_id?: string | null; guardian_permission_at?: string | null;
};

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-rule py-3">
      <dt className="text-xs uppercase tracking-wide text-ink-faint">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-ink">{children}</dd>
    </div>
  );
}

// Safe to render as a link only when it is a plain https URL.
const safeHref = (u: string) => (/^https:\/\//i.test(u) ? u : undefined);

export default async function CodeAlongSubmissionDetail({ params }: { params: Promise<{ id: string }> }) {
  await requireOrgInHostBrand("bcc");
  const { id } = await params;
  const ctx = await getSessionContext();
  if (!ctx) redirect("/");
  if (!canManageStudents(ctx.student?.role ?? "")) redirect("/dashboard/admin?notice=no-access");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const svc = createServiceClient();
  const { data } = await svc.from("code_along_submissions").select("*").eq("id", id).maybeSingle<Sub>();
  if (!data) notFound();

  // Files are private. Mint one-hour links only when an admin opens the page.
  const paths = [data.recording_path, ...(data.screenshot_paths ?? [])].filter((p): p is string => !!p);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: signed } = await svc.storage.from("code-along-submissions").createSignedUrls(paths, 3600);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  const link = (href: string | undefined, text: string) =>
    href ? <a href={href} target="_blank" rel="noopener noreferrer" className="underline">{text}</a> : <span>{text}</span>;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 sm:px-5 py-8 space-y-6">
      <BackLink href="/dashboard/admin/code-along-submissions" label="All submissions" />
      <PageHeader title={data.app_name} subtitle={`${data.name}, ${new Date(data.created_at).toLocaleString("en-US")}`} noWrap actions={<StatusSwitch id={data.id} status={data.status} />} />
      <dl>
        <Item label="Email">{data.email}</Item>
        <Item label="Account">{data.student_id ? "Signed in when they sent it" : "Not signed in, or sent before accounts were recorded"}</Item>
        <Item label="Under 18">{data.under_18 ? `Yes. Parent or guardian: ${data.guardian_email ?? "not given"}` : "No"}</Item>
        <Item label="Consent to feature">{data.consent_feature ? "Yes, with first name and app name" : "No. Do not feature."}</Item>
        <Item label="Zip code">{data.zip_code ?? "Not given"}</Item>
        <Item label="Parent or guardian permission">{data.guardian_permission_at ? `Ticked on ${new Date(data.guardian_permission_at).toLocaleString("en-US")}` : "Not recorded"}</Item>
        <Item label="Episode reached">{data.episode}</Item>
        <Item label="What the playlist is about">{data.playlist_about}</Item>
        <Item label="What they added">{data.added_text}</Item>
        {data.github_url && <Item label="GitHub">{link(safeHref(data.github_url), data.github_url)}</Item>}
        {data.recording_url && <Item label="Recording link">{link(safeHref(data.recording_url), data.recording_url)}</Item>}
        {data.recording_path && <Item label="Recording file">{link(urls.get(data.recording_path), "Open recording (link lasts one hour)")}</Item>}
        {(data.screenshot_paths?.length ?? 0) > 0 && (
          <Item label="Screenshots">
            <span className="flex flex-wrap gap-3">
              {data.screenshot_paths!.map((p, n) => (
                <span key={p}>{link(urls.get(p), `Screenshot ${n + 1}`)}</span>
              ))}
            </span>
            {data.screenshot_note && <span className="mt-2 block text-ink-soft">{data.screenshot_note}</span>}
          </Item>
        )}
      </dl>
    </div>
  );
}
