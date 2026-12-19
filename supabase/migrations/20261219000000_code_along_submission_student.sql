-- Code Along submissions: remember which account sent one, when the sender was signed in.
-- Additive and guarded; re-running is safe. The app writes this column best-effort after the
-- insert, so submissions keep working before this is applied.
alter table code_along_submissions add column if not exists student_id uuid references students(id) on delete set null;
create index if not exists code_along_submissions_student_idx on code_along_submissions (student_id) where student_id is not null;
