-- Library steps (Code Along v1). Additive only: two new tables, one new column on library_series,
-- one storage bucket. Nothing existing is changed or dropped. Re-running is safe.
--
-- A video can be split into steps marked by start times. Steps hang off the video row (not off the
-- YouTube id), and learner progress is keyed by step id, so swapping a video from YouTube to a
-- self-hosted file (an update of provider and source on the same row) keeps every learner's steps.

-- Admin-only until launched: a hidden series is filtered out for everyone but admins in the app
-- (src/lib/library/data.ts), even after LIBRARY_LAUNCHED=true. Flip it with an update, see docs/library.md.
alter table library_series add column if not exists hidden boolean not null default false;

create table if not exists library_steps (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references library_videos(id) on delete cascade,
  position int not null,
  title text not null,
  -- Instructions shown beside the video. Plain text; `backticks` render as inline code.
  body text,
  -- Where the step begins in the video. Clicking the step seeks the player here.
  start_seconds int not null default 0 check (start_seconds >= 0),
  -- JSON array of strings, one per checkbox. Next step unlocks when all are ticked.
  checklist jsonb not null default '[]'::jsonb,
  -- "Catch me up": a zip of the project as it stands at the end of this step (public bucket below).
  code_url text,
  created_at timestamptz not null default now(),
  unique (video_id, position)
);
create index if not exists library_steps_video_idx on library_steps (video_id, position);

create table if not exists library_step_progress (
  student_id uuid not null references auth.users(id) on delete cascade,
  step_id uuid not null references library_steps(id) on delete cascade,
  -- Indexes into the step's checklist that are ticked, e.g. [0,2].
  checked jsonb not null default '[]'::jsonb,
  done boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (student_id, step_id)
);

alter table library_steps enable row level security;
alter table library_step_progress enable row level security;

drop policy if exists "library_steps readable by all" on library_steps;
create policy "library_steps readable by all" on library_steps for select using (true);

drop policy if exists "library_step_progress owner select" on library_step_progress;
create policy "library_step_progress owner select" on library_step_progress for select using ((select auth.uid()) = student_id);
drop policy if exists "library_step_progress owner insert" on library_step_progress;
create policy "library_step_progress owner insert" on library_step_progress for insert with check ((select auth.uid()) = student_id);
drop policy if exists "library_step_progress owner update" on library_step_progress;
create policy "library_step_progress owner update" on library_step_progress for update using ((select auth.uid()) = student_id) with check ((select auth.uid()) = student_id);
drop policy if exists "library_step_progress owner delete" on library_step_progress;
create policy "library_step_progress owner delete" on library_step_progress for delete using ((select auth.uid()) = student_id);

-- Public bucket for the "Catch me up" code zips. Public on purpose: the zips are course material
-- anyone may download, and a plain URL is what library_steps.code_url stores. No storage policies:
-- with none, only the service role (or the dashboard) can upload, nobody else can write or list.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('code-along', 'code-along', true, 52428800, array['application/zip', 'application/x-zip-compressed'])
on conflict (id) do nothing;
