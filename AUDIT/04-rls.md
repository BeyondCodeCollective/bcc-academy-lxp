# 04 RLS test results

Harness: `tests/rls/` (see its README). Local PostgreSQL 18 scratch database `lxp_audit_rls`, rebuilt from scratch by
`tests/rls/setup.sh`, tested by `tests/rls/run.sh`. Full output of two clean consecutive runs (identical): `AUDIT/logs/rls-run.txt`.

Caveat first: the production schema was hand-built in the hosted project and is not reproducible from the repo.
Everything below is what the migrations in the repo produce, plus an inferred baseline. Production may differ.
Confirm each finding against the live project (pg_policies) before acting.

## Migrations

128 files in `supabase/migrations/` (excluding the `manual/` subfolder). Result: 126 applied, 2 skipped, 0 failed.

- Applied: 126, of which 1 needed an in-memory patch (see below) and 1 only applied on a retry pass.
- Skipped (explicit list in setup.sh): `_audit_probe.sql` (read-only probe for the SQL editor), `_catch_up.sql` (hand-written
  consolidation of every other file, replaying it only duplicates them).
- Patched in memory (repo file untouched): `announcements.sql`. Its `create index ... where expires_at > now()` is rejected by
  PostgreSQL (predicate must be IMMUTABLE), so this migration cannot have applied as written; production's `announcements`
  table must have been created some other way. The partial index was dropped so the table and its policies load.
  `fk_covering_indexes.sql` depends on that table.
- Applied late (retry pass): `program_rls.sql` is older than `programs.sql` in git history yet needs it, so the committed
  order is not replayable either.
- Ordering finding: most files have no timestamp prefix, so filename order is not authoring order. Plain alphabetical replay
  re-creates the `lunch_learns` signed-in policies that `20260626000000_lockdown_lunch_learns_and_bucket_listing.sql`
  drops, silently reopening that table. setup.sh uses git first-add order. Anyone rebuilding a database from the repo
  (a new environment, a branch database) must do the same or get a weaker schema.
- `move_catalyst_allowlist_to_forte.sql` applies in git order but only because `allowlist_per_track.sql` comes later; it is
  order-fragile.

## Tables missing from migrations (baselined in `tests/rls/01-baseline.sql`)

`students`, `cohorts`, `track_features`, `sessions`. All inferred, column provenance in the file.
Also noted: `resources` has a hand-created legacy ancestor (comment in `20260618100000_resources.sql:6`), but it is created
with `if not exists`, so it replays.
RLS on these four in production is unknown from the repo. Only `students` has a migration policy
(`Read own row or staff`), and no migration anywhere runs `enable row level security` on `students`. The baseline enables RLS
on `students` (assumption: prod has it on) and leaves `cohorts`, `track_features`, `sessions` off. If production
`students` has RLS off, the policy is inert and every student row (email, date_of_birth, zip, role) is readable and
writable by anyone with the anon key: that would be P0. Verify first.

## Results

| Suite | Pass | Fail | Info |
|---|---|---|---|
| 10 anon on every public table | 123 | 6 | 0 |
| 20 student S1 isolation | 44 | 3 | 19 |
| 30 student S1 writes / escalation | 50 | 0 | 4 |
| 40 staff scope (I1, AD1, AD2) | 165 | 30 | 9 |
| 50 catalog (RLS state, true policies, definer functions) | 64 | 7 | 36 |
| Total | 446 | 46 | 68 |

Of the 46 FAILs, 6 are baseline artifacts (anon insert on `cohorts`, `sessions`, `track_features`; `rls_enabled` on the same
three: those tables are RLS-off only because the baseline leaves them off). The other 40 collapse into the findings below.

What held: a student cannot escalate (role, is_staff, program_id, insert into students, instructor_tracks,
staff_program_access, staff_emails, allowlist, invites, admin_access_log), cannot write or delete another student's
submissions, reflections, attendance, surveys, enrollments, completions, tutor messages, exam attempts, week progress,
cannot self-issue a completion, and cannot self-enroll (insert on `student_tracks` is denied). A student can check in
only for themselves and only into their own program. Students cannot read S2/S3 data in any learner table except the
two below. Anon reads and writes nothing except the items below. 34 tables have RLS on with zero policies (deny-all, service
key only), listed as INFO in the log.

## Findings

Severity: P0 a student can read or change another person's data or escalate; P1 broad policy with a precondition (or a
low-sensitivity public read); P2 hygiene.

| # | Sev | Finding | Policy | Source |
|---|---|---|---|---|
| 1 | P1 | Any staff account (instructor included) reads every student row in every program (email, date_of_birth, zip, location, role). Test: I1, AD1, AD2 see other program's students. | `Read own row or staff` via `current_user_is_staff()` (not program scoped) | `20260626120000_students_select_own_or_staff.sql:19-45` |
| 2 | P1 | Staff of any program read, insert and delete attendance in every program (AD1 deleted 2 program B rows and inserted one for S3). Policy applies to role PUBLIC and checks only the caller's role. | `Privileged roles full access` | `roles.sql:27` |
| 3 | P1 | Any admin reads and writes `instructor_tracks` across programs, so one admin can grant instructor scope to anyone in any program (AD1 inserted a row for S3 in program B). | `Admins manage instructor tracks` | `roles.sql:49` |
| 4 | P1 | Any admin issues, edits or deletes track completions (certificates) in any program (AD1 inserted one for S3 in B). | `Admins can manage completions` | `track_completions.sql:20` |
| 5 | P1 | `track_completions` is readable by anon and by every student: all rows (student_id, track_slug, certificate_id, program_id) enumerable with the anon key. Intentional per `rls_consolidate_permissive_policies.sql:11`, but the whole table is exposed, not one certificate by id. | `Anyone can view certificates by ID` (`using (true)`, PUBLIC) | `track_completions.sql:31` |
| 6 | P1 | A student reads every classmate's attendance in their program (S1 sees S2's rows). Not cross-program. | `Students read own program attendance` | `program_rls.sql:19` |
| 7 | P1 | Any instructor or admin posts and edits announcements in any program (I1 inserted for B); announcements are readable by anon (no role clause). | `Admins and instructors can manage announcements`; `Students can read active announcements` | `announcements.sql:18`, `announcements.sql:28` |
| 8 | P1 | Unverified: no migration enables RLS on `students`; the only policy is inert without it. Prod likely has it on (hand-built). If not, P0. | none | absent; policy at `20260626120000_students_select_own_or_staff.sql:39` |
| 9 | P2 | `program_features` readable by everyone including anon (4 seeded rows). | `program_features readable by all` | `20260604000000_assessment_tables.sql:60` |
| 10 | P2 | Any authenticated user reads all programs' `resources`. | `Authenticated can read resources` | `20260618100000_resources.sql:33` |
| 11 | P2 | `current_user_is_staff()` is SECURITY DEFINER with `search_path=public` (good) but anon can EXECUTE it. The migration does `revoke all from public` + grant to authenticated, which does not remove Supabase's default per-role grants to anon (shim reproduces those defaults). Harmless result for anon (false), but unneeded surface. | n/a | `20260626120000_students_select_own_or_staff.sql:34-35` |
| 12 | P2 | Replay hazards: alphabetical order reopens `lunch_learns`; `announcements.sql` is not valid PostgreSQL; `program_rls.sql` and `move_catalyst_allowlist_to_forte.sql` are order-fragile. | n/a | see Migrations |

SECURITY DEFINER functions in public: `current_user_is_staff()` (search_path=public, executable by anon and authenticated),
`finalize_mvp_attendance_review(jsonb, uuid)` (search_path empty, not executable by anon or authenticated). No literal-true
policy remains after the lockdown migration besides #5, #9, #10 (lunch_learns signed-in policies are dropped when
migrations replay in the correct order).

Staff access is partly through RLS (attendance, announcements, instructor_tracks, track_completions, students) and
otherwise through the service key (tables with zero policies). The program scoping that CLAUDE.md describes for admins is not
enforced by RLS on the tables in findings 1 to 4 and 7; it must hold in app code, and a staff user with the public anon key
bypasses app code.

## Not covered

Service-key code paths, storage bucket behaviour, the four baseline tables' real policies, instructor-to-track scoping
(`instructor_tracks`) which is app-side only, and anything produced by hand in the hosted project after the last migration.
