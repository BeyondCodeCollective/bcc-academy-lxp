-- Events directory: public listing and feed fields (replaces Hivebrite).
-- Additive and idempotent. No existing column is touched.
alter table events add column if not exists cover_image_url text;
alter table events add column if not exists organizer_name text;
alter table events add column if not exists format text;
alter table events add column if not exists categories text[] not null default '{}';
alter table events add column if not exists age_min int;
alter table events add column if not exists age_max int;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'events_format_check') then
    alter table events
      add constraint events_format_check check (format is null or format in ('virtual', 'in_person', 'hybrid'));
  end if;
end $$;

create index if not exists idx_events_categories on events using gin (categories);
