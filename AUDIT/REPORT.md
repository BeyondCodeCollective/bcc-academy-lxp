# Audit report

Branch `audit/overnight-20261112`, 2026-11-12. Nothing ran against production, a hosted Supabase project, real email, or any third-party API. Detail lives in the per-phase files: `02-dead-code.md`, `03-static.md`, `04-unit-tests.md`, `04-rls.md`, `04-e2e.md`, `04-a11y.md`, `04-lighthouse.md`, `05-security.md`.

## 1. TL;DR

| | Count |
|---|---|
| Deleted | 6 files and 1 devDependency, 7 commits |
| Verified dead, not deleted | 22 files (old marketing home), left for you, see section 4 |
| Flagged dead, needs a decision | about 22 items |
| Bugs | 3 P0, 14 P1, about 25 P2 |
| Unit tests added | 22 files, 166 tests. Suite: 121 files, 1081 pass, 22 pinned expected-fail, 0 fail |
| RLS assertions added | 560 on a local scratch database: 446 pass, 46 fail, 68 info |
| E2E added | 93 tests x 2 viewports = 186 runs, all pass, 2 are pinned bugs |
| Static | tsc pass, build pass, eslint 193 errors, 5 critical advisories on `next` |

The 22 expected-fail unit tests and the 46 RLS failures are the bugs below, pinned so they flip when fixed. They are not flaky tests.

Not confirmed against production: every RLS finding comes from the migrations in the repo, and the schema there is not what production runs (section 5).

## 2. BROKEN

### P0

**P0-1. Emailed sign-in links are built on a host the caller chooses.**
- `src/app/login/actions.ts:62-78,140-190` (`sendLoginLink`), `src/app/join/[slug]/actions.ts:27-32,136-160` (`sendJoinLink`), `src/app/bcc/[slug]/enroll-action.ts:41,185` (`enrollInCourse`).
- Repro: call the server action with a victim's email and `origin: "https://evil.example.test"`. The platform emails the victim a genuine message whose link is `https://evil.example.test/auth/callback?token_hash=...` (or `/invite/<token>`). One click hands the attacker a valid sign-in token. This works for staff and master emails too. It needs the victim to click, but the email is real and comes from our sender.
- Confirmed by reading the code and by 5 pinned tests (`login/actions.test.ts`, `join/[slug]/actions.test.ts`, `bcc/[slug]/enroll-action.origin.test.ts`). There is no server-side host allowlist.
- Fix: ignore the client `origin`. Derive the host on the server from the request and check it against the known hosts in `DOMAIN_MAP`, or use one canonical site URL. One helper, three call sites.

Counted as three P0s (one per action). Same fix for all.

### P1

| # | Where | What | Fix |
|---|---|---|---|
| 1 | `src/app/api/fde/voice/route.ts:62-170` | No auth, no rate limit on a paid ElevenLabs proxy that also writes to Blob | Require a session, allowlist the fixed script lines by hash |
| 2 | `src/lib/programs/server.ts:105-140` | `program-override` cookie is trusted from any browser and beats host and header; with `src/app/api/week-progress/route.ts:40-50` an instructor reads another program's progress | Honor the cookie only for super_admin and master, after checking the session |
| 3 | `src/app/dashboard/admin/actions-students.ts:57-100` | `updateStudentAction` has no allowlist on `field`: a program admin can set `program_id`, `is_staff`, `email` | Allowlist of editable columns |
| 4 | `src/app/dashboard/admin/actions-students.ts:233-240` | `updateCohortAction` has no program check and spreads raw `data` into the update | Scope by program, pick fields |
| 5 | `src/app/dashboard/admin/actions-misc.ts:583` | `addFeedback` not scoped: any instructor writes feedback on another program's submission and triggers an email to that learner | Check the submission's program and track against the actor |
| 6 | `src/app/dashboard/admin/actions-misc.ts:194` | `deleteAnnouncement` not scoped to the actor's program | Same |
| 7 | `src/app/dashboard/admin/actions-tracks.ts:314,362` | `getSessionContent` and `getAllSessionContent` need only a session: any student can read meeting links, recording URLs, homework for any track. Whether the action ids are reachable from a student's browser bundle was not verified | Require enrollment or staff scope |
| 8 | `dashboard/track/[slug]/[week]/page.tsx:1049`, `dashboard/track/[slug]/page.tsx:669` | Stored XSS: `briefHtml` and `overviewCopy` render unsanitized, CSP allows inline script and eval. Writers: instructors, TAs, AI import from an untrusted link | Sanitize on write and on read |
| 9 | `src/app/dashboard/admin/actions-surveys.ts:106,131` | Public survey export returns names and emails across all programs to any instructor | Scope by program |
| 10 | `supabase/migrations/track_completions.sql:31` | Policy `using (true)`: anon lists every completion id, and `/certificate/<id>` shows the learner's name. A migration comment says this is intentional | Look up by id through a server route, drop the open policy |
| 11 | `supabase/migrations/20260626120000_students_select_own_or_staff.sql:19-45` | Any staff account, instructors included, reads every student in every program (email, date of birth, ZIP) through RLS | Scope the staff branch by program |
| 12 | `supabase/migrations/roles.sql:27,49`, `track_completions.sql:20`, `announcements.sql:18` | Staff policies are not program-scoped: attendance read, insert, delete; `instructor_tracks` grants; completions; announcements, all across programs | Add program predicates |
| 13 | `supabase/migrations/program_rls.sql:19` | A student reads classmates' attendance in the same program | Own rows only |
| 14 | No migration enables RLS on `students` | The policy in row 11 does nothing unless production has RLS on. If production does not, this is P0. Memory notes say a June check found all tables RLS-on; recheck with `select relrowsecurity from pg_class where relname='students'` | Add the migration either way |

Rows 10 to 14 matter only for code paths that use the anon key. Most of the app goes through the service key, where rows 2 to 9 are the real exposure.

### P2 (selected; full lists in the phase files)

- `src/app/api/switch-program/route.ts`: `?next=/%5Cevil.example.test` is an open redirect for admins. Use `safeNextPath`.
- `src/proxy.ts`: a non-JWT value in the auth cookie makes `getClaims` throw, giving a 500 instead of a redirect to `/login`.
- `src/app/auth/callback/route.ts:599`: `authError!.message` throws when `token_hash` arrives with a missing or unknown type.
- `src/app/api/calendar/event/route.ts:48`: CRLF injection through `uid`. `:31`: unparseable `start` gives a 500, should be 400.
- `src/lib/utils.ts:167`: `computeCurrentWeek` uses UTC midnight, so unit 1 opens about 4 hours early for Eastern cohorts.
- `src/app/api/week-progress/route.ts:28-48`: instructors see the whole program, not their assigned tracks.
- Cron routes, Eventbrite webhook, deploy-check: accept everything when the secret is unset, and compare with `!==`. Confirm `CRON_SECRET` and `EVENTBRITE_WEBHOOK_SECRET` are set on production and preview.
- Forbidden admin pages return 200 then redirect on the client, not 307 or 403.
- `supabase/migrations/announcements.sql`: index predicate uses `now()`, which Postgres rejects, so this file never applied as written.
- Migrations do not replay in filename order: alphabetical order reopens `lunch_learns` policies that the 2026-06-26 lockdown drops.
- `program_features` readable by anon; `resources` readable across programs; anon can execute `current_user_is_staff()`.
- Dependencies: `next` 16.2.6 has 5 critical advisories fixed in 16.4.1. Also tiptap, prosemirror-view, undici, zod, sharp. 59 production advisories in total.
- ESLint: 193 errors. 135 are unescaped entities in `src/app/help/help-center.tsx`, 28 are `<a>` for internal links in `admin-tabs.tsx`, 17 are React Compiler hook rules.
- 13 import cycles, 11 inside `src/lib/mvp`.
- The tiptap editor (635 KB chunk) is imported statically in `track-view.tsx` and `track-overview-form.tsx`.
- A11y: color contrast on 67 nodes (the `text-white/40` at 11px pattern), 4 unlabeled selects on the admin people tab, 6 focusable elements inside the hidden mobile nav.

## 3. DELETED

Each is its own commit. Typecheck and unit tests were green after each, and the production build passes at the end.

| Commit | Removed |
|---|---|
| `03f83747` | `src/lib/course-summary.ts` |
| `62e5aff8` | `src/components/copy-invite-link.tsx` |
| `f7533157` | `src/app/dashboard/admin/allowlist/allowlist-form.tsx` |
| `8ba21743` | `src/app/dashboard/admin/allowlist/track-picker.tsx` |
| `eb248421` | `src/app/dashboard/admin/invites/invites-panel.tsx` |
| `bf83948c` | `src/app/dashboard/admin/surveys/unified-surveys-dashboard.tsx` |
| `90ea417d` | devDependency `@anthropic-ai/sdk` |

Other changes: `d2739e79` adds ESLint ignores so bare `eslint` finishes in 11 seconds and no longer crashes the heap, plus one `prefer-const`. `.gitignore` gained `tests/e2e/test-results/`.

## 4. NEEDS MY DECISION

**Verified dead, not deleted.** The old marketing home: `src/components/marketing/MarketingHome.tsx` and 17 section components (everything in that folder except `BrandWordmark.tsx`), `src/lib/marketing-motion.ts`, `src/data/marketing/{facilitators,hubs,sessions}.ts`. Nothing outside the set imports them; the apex page uses `ApexEntry` and `HeroVideo`. I did not delete them because the removal command was stopped by a tool safety check and I did not work around it. Safe to remove in one commit.

Also verified unused, left in place as low value: `.scrollbar-hide` in `globals.css`, six color tokens, 31 exported symbols and 6 types (lists in `02-dead-code.md`).

| Item | Evidence | Risk if deleted |
|---|---|---|
| `/platform`, `/platform-atlas`, `/platform-brief`, `/platform-features`, `/platform-map` | Linked only from each other, docs, one script | Funders may hold the URLs |
| Eventbrite stack (webhook, claim route, funnel lib, widget, `eventbrite_orders`) | Dormant. The widget renders only when a `landing_pages` row has `eventbrite_event_id`. Cannot tell without the database; the SQL to check is in `02-dead-code.md` | Breaks a live campaign if any row is set |
| `/api/auth/check-email`, `/api/auth/account-exists`, `/api/upload`, `/api/week-progress` | Zero callers in the repo | Low. Check production logs for hits first |
| `/api/quiz/results` | Called by the quiz, but email is switched off by a constant | Product call: ship or drop |
| `/apply/sbft` and the unused apply forms under `/apply/home-for-summer` | Pages show a closed notice; forms unused | Lose the easy reopen |
| `/assessment-preview` | No inbound link | Probably LPAT work in progress |
| Redirect shims: `/dashboard/admin/surveys/all`, `/dashboard/mass/[week]`, `/dashboard/techplus/[week]` | Zero links | Old bookmarks |
| 7 `lpat_*` tables | No code references, created 2026-10-04 | Likely work in progress |
| `archive/` (52 files), `demo/`, `learnerpathwayassessmenttoolbuildpacket/`, `qr-codes/`, two screenshots, three HTML one-sheets, a PDF, `board-meeting-script.md` at the repo root | No code or config references | Human content. Move out of the repo |
| 65 files under `public/` | No reference by name (`logs/public-unreferenced.txt`) | May be linked from emails or outside sites |
| 24 of 26 files in `scripts/` | Not wired into `package.json` | Some are ops tools |
| `AGENTS.md`, `README.md` | Point to a path that does not exist | Doc fix only |
| 35 env vars used in code but missing from `.env.local.example` | List in `02-dead-code.md` | None; add them |

Kept after checking: both Network+ exam files (both registered), `/api/warm-eu`, all cron routes, emailed and QR link targets. WordPress has zero references; Hivebrite appears only in comments and CSV import help text.

## 5. Test coverage gaps remaining

- **No reproducible schema.** `students`, `cohorts`, `track_features`, `sessions` have no `CREATE TABLE`. The RLS harness uses an inferred baseline, so its results describe the migrations, not production. A `supabase db dump --schema-only` from production, committed as the baseline, fixes this and makes the harness authoritative.
- Zoom live-join gating (session day only, retires 30 minutes after end) is inline in a page file and cannot be unit tested without extracting it.
- Not reached: attendance compute and Zoom sync, certificate issue idempotency, `recording_url` blob versus presigned handling, the calendar token feed, seat limits and full-cohort behavior.
- Only two cron routes have bearer tests; the rest share the pattern.
- E2E runs against a Supabase stub that does not scope rows per caller, so instructor scoping is checked at the UI level only. No e2e covers real sign-in, real email, Zoom, or uploads.
- The existing `tests/smoke` and `tests/qa` suites were not run: both default to the production URL.
- Lighthouse: public pages only (performance 83 to 91, accessibility 95 to 100). Logged-in dashboards were not scored. Numbers come from a local production build and are relative.
- Server action ids: whether a student's browser can invoke admin actions was not exercised at runtime.

## 6. Security findings

Section 2 holds the P0 and P1 list. Summary of the rest from `05-security.md`:

- No hardcoded secrets found. No env file has ever been committed.
- RLS is enabled on all 60 tables that migrations create; 34 have no policies, which is deny-all and correct for service-key tables.
- What held under test: a student cannot change their own role, program, or staff flag; cannot enroll themselves or issue a completion; cannot write or delete another student's rows. Anon reads nothing beyond `track_completions`, `announcements`, and `program_features`.
- "Preview as student" refused admin URLs and actions in the local e2e run.
- CSP still allows `unsafe-inline` and `unsafe-eval`; one route relaxes to `default-src *`.
- Minors' data: no retention policy in code, no family data export.
- During e2e setup one early browser run loaded Google Analytics and DoubleClick scripts from the app's own pages before outbound requests were blocked. No credentials or app data were involved.

## 7. Suggested next PRs (small, in order)

1. Server-derived origin for emailed links (P0-1). One helper, three call sites; the 5 pinned tests become plain tests.
2. Auth on `/api/fde/voice`.
3. `program-override` cookie honored only for super_admin and master.
4. Field allowlist in `updateStudentAction` and `updateCohortAction`; program scope on `addFeedback`, `deleteAnnouncement`, survey export, `getSessionContent`.
5. Sanitize `briefHtml` and `overviewCopy`.
6. Bump `next` to 16.4.1 or later, plus tiptap.
7. Commit a production schema dump as the migration baseline; enable RLS on `students` in a migration; rerun `tests/rls`.
8. Program-scope the staff RLS policies and replace the open `track_completions` policy.
9. `safeNextPath` in `/api/switch-program`; the small P2 fixes in the calendar route, auth callback, and proxy.
10. Delete the marketing home cluster; move root clutter and `archive/` out of the repo; fix `AGENTS.md` and `.env.local.example`.
11. Lint cleanup: `help-center.tsx` entities, `<Link>` in `admin-tabs.tsx`; then make `pnpm lint` a required check.
12. Wire `pnpm test` plus the local Playwright suite into CI; load the tiptap editor with `dynamic()`.

## Local side effects

- Local Homebrew Postgres: database `lxp_audit_rls` and NOLOGIN roles `anon`, `authenticated`, `service_role`, `authenticator`, `supabase_admin`. Remove with `dropdb lxp_audit_rls` and `drop role` if unwanted.
- `.env.e2e.local` in the worktree (gitignored, fake values only).
