-- Reversible archive for landing pages and events (#1481, audit F9).
-- Null means live. A timestamp means hidden from public pages and from the
-- admin lists until restored. Rows are never deleted.
alter table landing_pages add column if not exists archived_at timestamptz;
alter table events add column if not exists archived_at timestamptz;
