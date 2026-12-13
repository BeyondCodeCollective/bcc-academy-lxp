-- Contacts hub v1, capture only (#1422, design: docs/design/contacts-hub.md).
-- Additive: new tables and one function, IF NOT EXISTS, no drops, nothing existing is touched.
-- Nothing syncs out of these tables. No consent is inferred: every contact is
-- 'unknown' unless the email is already in contact_suppressions.
-- Service role only. RLS is on with no policies, so anon and authenticated see
-- nothing; brand scoping and the master-only cross-brand read live in the app
-- (src/lib/contacts/read.ts), because the service role bypasses RLS.

create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  brand text not null check (brand in ('bcc', 'bgc')),
  email text not null,
  email_norm text generated always as (lower(btrim(email))) stored,
  first_name text,
  last_name text,
  phone text,
  city_state text,
  zip text,
  roles text[] not null default '{}'
    check (roles <@ array['learner','registrant','applicant','volunteer','partner','staff','other']),
  student_id uuid references students(id) on delete set null,
  is_minor boolean not null default false,
  is_test boolean not null default false,
  marketing_status text not null default 'unknown'
    check (marketing_status in ('unknown', 'opted_in', 'unsubscribed', 'suppressed')),
  marketing_status_at timestamptz,
  marketing_basis text,
  marketing_source_id uuid,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand, email_norm)
);

create index if not exists contacts_student_idx on contacts (student_id) where student_id is not null;
create index if not exists contacts_brand_status_idx on contacts (brand, marketing_status) where deleted_at is null;

-- Where each contact came from. Append-only; the unique key makes re-runs idempotent.
create table if not exists contact_sources (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references contacts(id) on delete cascade,
  source_type text not null
    check (source_type in ('signup','admin_add','enrollment','invite','allowlist','application','survey',
                           'event_registration','eventbrite','hivebrite_import','csv_import','crm_pull')),
  source_table text not null,
  source_ref text not null,
  program_id uuid references programs(id),
  consent_snapshot jsonb,
  created_at timestamptz not null default now(),
  unique (source_type, source_table, source_ref)
);

create index if not exists contact_sources_contact_idx on contact_sources (contact_id);

-- Hashes of emails that must never be re-added or re-synced. No plaintext.
create table if not exists contact_suppressions (
  brand text not null check (brand in ('bcc', 'bgc')),
  email_hash text not null,
  reason text not null check (reason in ('unsubscribed', 'deletion_request', 'bounced', 'complaint')),
  created_at timestamptz not null default now(),
  primary key (brand, email_hash)
);

alter table contacts enable row level security;
alter table contact_sources enable row level security;
alter table contact_suppressions enable row level security;

-- One transaction: upsert the contact (per brand, lowercase email), record its
-- source. Dedupe rules: names, phone and location fill only when empty; roles
-- are unioned; is_minor and is_test only ever turn on; marketing_status is never
-- changed here (v1 infers no consent), except a new contact whose email hash is
-- suppressed starts 'suppressed' so an import cannot resurrect it.
create or replace function upsert_contact(
  p_brand text,
  p_email text,
  p_first_name text,
  p_last_name text,
  p_phone text,
  p_city_state text,
  p_zip text,
  p_role text,
  p_student_id uuid,
  p_is_minor boolean,
  p_is_test boolean,
  p_source_type text,
  p_source_table text,
  p_source_ref text,
  p_program_id uuid,
  p_consent_snapshot jsonb
) returns table (out_id uuid, out_created boolean, out_is_minor boolean, out_status text)
language plpgsql
security invoker
set search_path = public, extensions
as $$
declare
  v_norm text := lower(btrim(coalesce(p_email, '')));
  v_hash text;
  v_id uuid;
  v_created boolean;
  v_minor boolean;
  v_status text;
begin
  if v_norm = '' or position('@' in v_norm) < 2 then
    raise exception 'upsert_contact: invalid email' using errcode = '22023';
  end if;
  v_hash := encode(sha256(convert_to(v_norm, 'UTF8')), 'hex');

  insert into contacts as c (
    brand, email, first_name, last_name, phone, city_state, zip, roles,
    student_id, is_minor, is_test, marketing_status, marketing_status_at
  ) values (
    p_brand, btrim(p_email),
    nullif(btrim(p_first_name), ''), nullif(btrim(p_last_name), ''), nullif(btrim(p_phone), ''),
    nullif(btrim(p_city_state), ''), nullif(btrim(p_zip), ''),
    case when p_role is null then '{}'::text[] else array[p_role] end,
    p_student_id, coalesce(p_is_minor, false), coalesce(p_is_test, false),
    case when exists (select 1 from contact_suppressions s where s.brand = p_brand and s.email_hash = v_hash)
      then 'suppressed' else 'unknown' end,
    case when exists (select 1 from contact_suppressions s where s.brand = p_brand and s.email_hash = v_hash)
      then now() end
  )
  on conflict (brand, email_norm) do update set
    first_name = coalesce(nullif(c.first_name, ''), excluded.first_name),
    last_name  = coalesce(nullif(c.last_name, ''), excluded.last_name),
    phone      = coalesce(nullif(c.phone, ''), excluded.phone),
    city_state = coalesce(nullif(c.city_state, ''), excluded.city_state),
    zip        = coalesce(nullif(c.zip, ''), excluded.zip),
    roles      = (select coalesce(array_agg(distinct r order by r), '{}') from unnest(c.roles || excluded.roles) r),
    student_id = coalesce(c.student_id, excluded.student_id),
    is_minor   = c.is_minor or excluded.is_minor,
    is_test    = c.is_test or excluded.is_test,
    last_seen_at = now(),
    updated_at = now()
  returning c.id, (xmax = 0), c.is_minor, c.marketing_status
  into v_id, v_created, v_minor, v_status;

  insert into contact_sources (contact_id, source_type, source_table, source_ref, program_id, consent_snapshot)
  values (v_id, p_source_type, p_source_table, p_source_ref, p_program_id, p_consent_snapshot)
  on conflict (source_type, source_table, source_ref) do nothing;

  return query select v_id, v_created, v_minor, v_status;
end $$;

revoke all on function upsert_contact(text, text, text, text, text, text, text, text, uuid, boolean, boolean, text, text, text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function upsert_contact(text, text, text, text, text, text, text, text, uuid, boolean, boolean, text, text, text, uuid, jsonb)
  to service_role;
