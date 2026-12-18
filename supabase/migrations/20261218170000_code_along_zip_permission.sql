-- Code Along submissions: zip code and parent/guardian permission. Additive only: two new
-- nullable columns. Older rows keep null for both. Safe to re-run.
alter table code_along_submissions add column if not exists zip_code text;
alter table code_along_submissions add column if not exists guardian_permission_at timestamptz;
