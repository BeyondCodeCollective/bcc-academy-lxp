-- Code Along app submissions (BCC). Additive only: one new table and one new private storage
-- bucket. Nothing existing is touched. Re-running is safe: every create is guarded.
--
-- Writes happen only in the server route (service role). There is no anon or authenticated
-- insert policy, so the public cannot write to the table directly. Only admins can read and
-- update rows through RLS; the admin pages use the service role as well.

create table if not exists code_along_submissions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  brand text not null default 'bcc',
  name text not null,
  email text not null,
  under_18 boolean not null default false,
  guardian_email text,
  app_name text not null,
  github_url text,
  recording_url text,
  recording_path text,
  screenshot_paths text[] not null default '{}',
  screenshot_note text,
  playlist_about text not null,
  episode text not null,
  added_text text not null,
  consent_feature boolean not null default false,
  status text not null default 'new' check (status in ('new', 'reviewed', 'featured')),
  reviewed_at timestamptz,
  reviewed_by uuid
);
create index if not exists code_along_submissions_created_idx on code_along_submissions (created_at desc);

alter table code_along_submissions enable row level security;

drop policy if exists "code_along_submissions admin select" on code_along_submissions;
create policy "code_along_submissions admin select" on code_along_submissions for select
  using (exists (select 1 from students s where s.id = (select auth.uid()) and s.role in ('admin', 'super_admin')));
drop policy if exists "code_along_submissions admin update" on code_along_submissions;
create policy "code_along_submissions admin update" on code_along_submissions for update
  using (exists (select 1 from students s where s.id = (select auth.uid()) and s.role in ('admin', 'super_admin')))
  with check (exists (select 1 from students s where s.id = (select auth.uid()) and s.role in ('admin', 'super_admin')));

-- Private bucket: no public read and no storage policies. The server mints signed upload URLs
-- for the form and signed read URLs for admins. Mime types and the 100 MB cap are enforced here too.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'code-along-submissions', 'code-along-submissions', false, 104857600,
  array['video/mp4', 'video/quicktime', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif']
)
on conflict (id) do nothing;
