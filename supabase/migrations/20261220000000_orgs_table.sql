-- Partner white-label front door, step 1 (#1438, design: docs/design/partner-front-door.md).
-- One row per organization, replacing the brand constants over later steps.
-- This step changes nothing visible: no code reads orgs yet, and programs.org
-- keeps working. programs.org_slug mirrors programs.org via a trigger until
-- nothing reads the old column.
--
-- Seeded rows copy today's constants (BRAND_HOSTS, ORG_LABELS, EMAIL_BRANDS,
-- public-feed-cors). A vitest parity test fails if they drift.
--
-- RLS: on, with no policies. Only the service client reads and writes orgs.

create table if not exists orgs (
  slug            text primary key check (slug ~ '^[a-z][a-z0-9-]{1,30}$'),
  name            text not null,
  kind            text not null default 'partner' check (kind in ('owner','partner')),
  status          text not null default 'draft' check (status in ('draft','live','paused')),
  primary_host    text not null unique check (primary_host = lower(primary_host) and primary_host !~ '[:/]'),
  extra_hosts     text[] not null default '{}',
  theme           jsonb not null default '{}',
  logo_url        text,
  email_logo_url  text,
  email_from_name text not null,
  email_from_addr text,
  email_reply_to  text,
  site_url        text not null,
  feed_origins    text[] not null default '{}',
  created_at      timestamptz not null default now()
);

alter table orgs enable row level security;

insert into orgs (slug, name, kind, status, primary_host, email_from_name, site_url, feed_origins)
values
  ('bcc', 'Beyond Code Collective', 'owner', 'live', 'learn.wearebcc.org', 'BCC Academy',
   'https://www.wearebcc.org', array['https://www.wearebcc.org', 'https://wearebcc.org']),
  ('bgc', 'Black Girls Code', 'owner', 'live', 'learn.wearebgc.org', 'Black Girls Code',
   'https://www.wearebgc.org', array['https://www.wearebgc.org', 'https://wearebgc.org'])
on conflict (slug) do nothing;

alter table programs add column if not exists org_slug text references orgs(slug);
update programs set org_slug = org where org_slug is null;
alter table programs alter column org_slug set not null;
create index if not exists idx_programs_org_slug on programs(org_slug);

-- Keep org_slug equal to org while both exist. Writers still set org only.
create or replace function programs_sync_org_slug() returns trigger
language plpgsql set search_path = public as $$
begin
  new.org_slug := new.org;
  return new;
end;
$$;

drop trigger if exists programs_sync_org_slug on programs;
create trigger programs_sync_org_slug
  before insert or update of org on programs
  for each row execute function programs_sync_org_slug();

comment on table orgs is 'One row per owning organization (owner: bcc, bgc; partner: white-label doors). Source of truth for brand config once steps 2 to 4 of docs/design/partner-front-door.md land.';
