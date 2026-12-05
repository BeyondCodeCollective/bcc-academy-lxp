-- Org tag on every program (#1435, goal #1433 Front doors).
-- Each organization gets its own learn.* entrance, and each entrance lists only
-- its own programs. programs had only is_dynamic; this adds the owning org.
--
-- Values: 'bcc' (Beyond Code Collective) or 'bgc' (Black Girls Code).
-- Backfill is explicit per existing row: bgc stays with BGC, everything else is
-- BCC. Fonz confirms the per-program mapping in the PR before this is applied.
--
-- No policy changes: the column is read through the existing "Authenticated
-- users can read programs" policy, and writes go through the service client in
-- a master-only server action (updateProgramOrgAction).

alter table programs add column if not exists org text;

update programs set org = 'bgc' where org is null and slug = 'bgc';
update programs set org = 'bcc' where org is null;

alter table programs alter column org set default 'bcc';
alter table programs alter column org set not null;

alter table programs drop constraint if exists programs_org_check;
alter table programs add constraint programs_org_check check (org in ('bcc', 'bgc'));

create index if not exists idx_programs_org on programs(org);

comment on column programs.org is 'Owning organization (bcc or bgc). Drives which programs each learn.* entrance lists. Only master may change it.';
