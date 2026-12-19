-- An event can send people to an outside page instead of taking its own registration:
-- a button label plus a URL (https or mailto). Additive and reversible:
--   alter table events drop column cta_label, drop column cta_url;
alter table events add column if not exists cta_label text;
alter table events add column if not exists cta_url text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'events_cta_url_check') then
    alter table events
      add constraint events_cta_url_check check (cta_url is null or cta_url ~ '^(https://|mailto:)');
  end if;
end $$;
