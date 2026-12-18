-- Optional code snippet per Library step, shown under the step's checklist with a Copy code button.
-- Additive only: two nullable/defaulted columns, no drops or renames.
alter table library_steps add column if not exists code text;
alter table library_steps add column if not exists code_language text not null default 'swift';
