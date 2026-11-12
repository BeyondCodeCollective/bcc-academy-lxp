# Phase 5: Security and data review (static, report only)

Method: code reading only. No runtime, no DB, no network. No secret values printed. Line numbers are on branch `audit/overnight-20261112`.

## Findings (sorted by severity)

| # | Sev | Where | Issue |
|---|---|---|---|
| 1 | P0 | `src/app/login/actions.ts:62-78,150-190` | Client-supplied `origin` is baked into the emailed magic link (account takeover) |
| 2 | P0 | `src/app/bcc/[slug]/enroll-action.ts:41,185` | Same class: `origin` builds the emailed `/invite/<token>` link for any email |
| 3 | P0 | `src/app/join/[slug]/actions.ts:27-32,109,136,175` | Same class: `origin` in join magic link and OTP redirect |
| 4 | P1 | `supabase/migrations/track_completions.sql:31` | Anon policy `using (true)` on `track_completions`: anyone with the public anon key lists every completion and certificate id |
| 5 | P1 | `src/app/dashboard/admin/actions-tracks.ts:314,362` (`getSessionContent`, `getAllSessionContent`) | Gate is "any logged-in user"; any student can read meeting links, recording URLs, homework text for any track/week |
| 6 | P1 | `src/app/dashboard/track/[slug]/[week]/page.tsx:1049`, `track/[slug]/page.tsx:669`; writes at `actions-tracks.ts:250,445` | Stored XSS: raw HTML from DB rendered, no sanitizer anywhere, CSP allows inline and eval |
| 7 | P1 | `src/app/dashboard/admin/actions-students.ts:57-100` (`updateStudentAction`) | `field` is not validated at runtime; any column of `students` can be set (e.g. `program_id`) |
| 8 | P1 | `src/app/dashboard/admin/actions-students.ts:233-240` (`updateCohortAction`) | No program scope on `cohortId`, raw `data` object passed to `.update` (mass assignment incl. `program_id`) |
| 9 | P1 | `src/app/dashboard/admin/actions-misc.ts:583` (`addFeedback`) | `submissionId` unscoped; any instructor can comment on any program's submission and trigger an email to that learner |
| 10 | P1 | `src/app/dashboard/admin/actions-misc.ts:194` (`deleteAnnouncement`) | `announcementId` unscoped; any instructor/admin deletes any program's announcement |
| 11 | P1 | `src/lib/programs/server.ts:105-140` + `src/app/api/week-progress/route.ts:40-50` | `program-override` and `preview-as-student` cookies are client-settable and trusted for program context; `getProgramId()` follows them. Comment "only super-admins can set this cookie" is false |
| 12 | P1 | `src/app/api/fde/voice/route.ts:63-130` | Known: unauthenticated paid ElevenLabs proxy, no rate limit (confirmed) |
| 13 | P2 | `src/app/api/switch-program/route.ts:62-66` | Open redirect: `next=/\evil.com` passes `startsWith("/") && !startsWith("//")`; `safeNextPath` is stricter and not used here. Admin-session precondition |
| 14 | P2 | `src/app/api/attendance/route.ts:36-50`, `api/upload/route.ts:36` | Admin-panel routes do not call `isPreviewingAsStudent`, so "preview as student" is not a real restriction on these two routes. Attendance upsert also runs on the user-scoped client (RLS-dependent, not verifiable) |
| 15 | P2 | `src/app/api/week-progress/route.ts`, `session-content/route.ts`, `actions-surveys.ts:1039` (`getTrackSurveyResponses`, returns zip and DOB) | `instructor` role is not track-scoped here; sees whole program |
| 16 | P2 | `src/app/dashboard/admin/instructor/actions.ts:75` `revokeCheckpointAction`; `actions-tracks.ts:568` `removeInstructorTrack` | studentId/trackSlug not program-scoped (second is a documented choice) |
| 17 | P2 | `src/app/dashboard/track/actions.ts:73-160,276` | `submitProject`, `submitReflection`, `markVideoWatched` need only a session: no enrollment check; `program_id` comes from the spoofable cookie. Pollutes analytics. `links[].url` and `files[].url` are not scheme-checked (React 19 blocks `javascript:` hrefs, so low) |
| 18 | P2 | `src/app/login/actions.ts:126` | Enumeration oracle: "not on our invite list" vs success. Contradicts the always-true design of `/api/auth/check-email`. No app rate limit on `sendLoginLink`, `verifyLoginCode`, `sendJoinLink`, `enrollInCourse`, `requestWithdrawConfirmation`, `apply/*` |
| 19 | P2 | `src/app/api/cron/*`, `hooks/deploy-check/route.ts:17-22`, `eventbrite/webhook/route.ts:50` | Fail open when secret unset; `!==` compare (not constant time); deploy-check accepts secret in query string. If preview deployments lack `CRON_SECRET` they are anonymous triggers for sentinel email, certificate issue, zoom import |
| 20 | P2 | `src/app/invite/[token]/route.ts:20-30` | Invite token is a random 32-ish char secret (good) but no expiry and not single-use (`used_at` is set, never checked). Long-lived login bearer in email |
| 21 | P2 | `src/app/api/eventbrite/claim/route.ts` | Unauthenticated; any order id triggers ~9s Eventbrite lookups and a confirmation email to that buyer. In-memory per-IP limit only. Token not echoed (good) |
| 22 | P2 | `src/app/api/calendar/event/route.ts:41` | `UID:${uid}` is not escaped: CRLF in query param injects ICS lines in a download served from our domain |
| 23 | P2 | `supabase/migrations/20260618100000_resources.sql:33` | Any authenticated user may `select *` from `resources` via anon key (all programs) |
| 24 | P2 | `src/app/dashboard/admin/landing/actions.ts:~395` | Landing uploads accept `image/svg+xml` into a public bucket (script runs on the Supabase storage origin, not ours) |
| 25 | P2 | `src/lib/supabase/server.ts` | No `import "server-only"` guard on the service-key module (no client file imports it today) |
| 26 | P2 | `src/app/api/events/route.ts` | `metadata` object stored unbounded from an authenticated client |
| 27 | P2 | `src/lib/auth/admins.ts:6-32` | Real staff emails hardcoded as default super_admin/master (privilege by email string; fine only while login is bound to verified inbox, see #1-3) |
| 28 | P2 | `src/app/dashboard/admin/allowlist/actions.ts:173,221`; `src/app/login/actions.ts:196` | Learner email addresses written to logs |
| 29 | P2 | `next.config.ts:158` | One path serves `default-src * 'unsafe-inline' 'unsafe-eval'` (known) |
| OK | | public survey, apply forms, quiz, csp-report, calendar token feed, zoom-frame, video proxy | Unauthenticated by design; inputs sanitized or inert (see table) |

### Repro and fix for P0/P1

**#1 login origin (P0).** Repro (text only): call the `sendLoginLink` server action (or POST the form action) with `email=<allowlisted or privileged address>` and `origin=https://attacker.example`. Code builds `redirectTo=${origin}/auth/callback` (`:78`), then `callbackUrl.pathname="/auth/confirm"` on that host with a valid `token_hash` (`:171-175`) and emails it via Resend from the real sender. Victim clicks, attacker's host receives `token_hash`, attacker verifies it with Supabase and holds the session. Privileged emails bypass the allowlist, so a super_admin address is a valid target. Fix: ignore the argument; derive origin from a server constant (`NEXT_PUBLIC_SITE_URL`) or the request host after checking it against `CANONICAL_HOST`.

**#2 enroll origin (P0).** Repro: call `enrollInCourse` with `email=<existing learner>`, any valid open landing slug, `origin=https://attacker.example`. Email (`:185`) contains `https://attacker.example/invite/<token>`; the attacker reads the token from their own host logs, then opens the real `/invite/<token>` which mints a session for that email. Fix: same server-derived origin.

**#3 join origin (P0).** Same as #1 through `sendJoinLink` (`:109,136`). Not fully traced whether the link uses `hashed_token` on `origin`; treat as same class until fixed.

**#4 track_completions (P1).** Repro: with the public anon key, GET `/rest/v1/track_completions?select=*`. Policy has no role clause so it covers `anon`. Returns student_id, track_slug, certificate_id for every learner; each certificate_id opens `/certificate/<id>` which shows the learner name (`src/app/certificate/[id]/page.tsx`, `loadCertificate`). The consolidate migration calls it intentional. Fix: drop the policy; the certificate page already reads via the service client.

**#5 session content (P1).** Repro: logged-in student invokes the `getAllSessionContent("<other-track>")` server action (id found in a client bundle if any client imports it, else not reachable). Returns `meeting_link*`, `recording_url*`, homework text for courses and unreleased weeks the student is not enrolled in. Not verified: whether Next exposes the action id when no client component imports it; needs runtime check. Fix: require enrollment or staff scope inside both functions; the admin route already has a role check, the actions do not.

**#6 XSS (P1).** Repro: an instructor or TA saves `<img src=x onerror=...>` in session `description` (`saveSessionContent`) or track `description` (`saveTrackOverview`); every learner and admin viewing the page runs it. Also reachable through AI course import of an untrusted link (draft is admin-reviewed but HTML is not stripped). Escalation path: instructor script runs in a super_admin or master browser and calls any server action. Fix: sanitize on write and read (sanitize-html or DOMPurify allowlist: p, ul, ol, li, a, strong, em, h2-h4, br), then drop `unsafe-inline` once nonces are wired.

**#7 updateStudentAction (P1).** Repro: as an admin, call the action with `field="program_id"` or `"email"` or `"is_staff"` and any value for a student in your program. Only `first_name`, `last_name`, `role` have branches; everything else flows to `.update({[field]: value})`. Moves learners across tenants or flips flags. Fix: `if (!["cohort_id"].includes(field)) throw`, and check `cohort_id` belongs to the actor's program.

**#8 updateCohortAction (P1).** Repro: as any manage_students user, call with another program's `cohortId` and `{program_id: ...}`. Fix: load cohort, check program with `allowedProgramIdsForActor`, whitelist the three fields.

**#9 addFeedback (P1).** Repro: as any instructor, call with a `submissionId` from another program. Row inserted with your reviewer id; `notifyFeedback` emails that learner. Fix: join submission to program/track and check `assertTrackInActorProgram` plus instructor_tracks.

**#10 deleteAnnouncement (P1).** Repro: as any instructor (access_admin_panel), call with any announcement id. Fix: fetch row, `resolveProgramForActor` on its program.

**#11 cookies (P1).** Repro: set cookie `program-override=<other-slug>` (not httpOnly, set client-side in several admin files) or hand-craft `preview-as-student=<track>`; `getProgram()` returns that program with no check against the user's home or grants (`programs/server.ts:105-140`). `/api/week-progress` then returns `week_progress` and `submissions` metadata for that program's students to any admin-panel role (instructor included). Learner reads that use `getProgramId()` follow the same cookie. Fix: only honor the override when the session user is super_admin, master, or granted that program (`getGrantedProgramSlugs`); never trust the preview cookie without `canAccessAdminPanel`.

**#12 fde/voice (P1).** Repro: `GET /api/fde/voice?text=<1200 chars>` in a loop, varying text so the hash cache misses. Spends ElevenLabs credit and writes to Blob. Fix: allowlist hashes of the fixed script, session plus per-user limit for personalized lines.

## Route auth table (42 route files)

Service key column: y = file calls `createServiceClient`.

| Route | Methods | Auth | Svc | Verdict |
|---|---|---|---|---|
| admin/exit-surveys/csv | GET | requireAdmin | y | OK |
| attendance | POST DELETE GET | session + role + instructor track + same-program check | y (+user client for upsert) | OK, see #14 |
| auth/account-exists, auth/check-email | POST | none, rate limited, constant reply | n | OK (inert) |
| calendar/[token] | GET | uuid `calendar_token` capability URL | y | OK (token is bearer; rotate if leaked) |
| calendar/event | GET | none, no data | n | OK, see #22 |
| certificates/[id]/pdf | GET | requireManager | y | OK |
| cron/certificates, daily-snapshot, events-waitlist, sentinel, ta-digest, zoom-attendance, zoom-recordings, warm, warm-eu | GET | bearer CRON_SECRET, open if unset | y | P2 #19 |
| cron/events-comms, signup-reminders | GET | same | via lib | P2 #19 |
| csp-report | POST | none; logs 3 report fields | n | OK (log injection of attacker strings only) |
| dev-login | POST | `NODE_ENV==="development"` and host localhost or `*.vercel.app` | n | OK in prod builds. Sets demo cookie for any email in dev; `.vercel.app` host check is moot because prod/preview builds are not NODE_ENV=development |
| eventbrite/claim | POST | none, 8/min/IP in-memory | via lib | P2 #21 |
| eventbrite/webhook | POST | shared secret via `?key=` or header, timingSafeEqual, open if unset | via lib | P2 #19 (secret in URL is logged) |
| events/[id]/csv, survey-csv | GET | requireCapability | y | OK |
| events | POST | session | y | P2 #26 |
| fde/voice | GET POST | none | n | P1 #12 |
| hooks/deploy-check | POST GET | CRON_SECRET (query or bearer), open if unset | y | P2 #19 |
| insights/csv, insights/pdf, locations/csv | GET | requireCapability | y | OK |
| instructor | POST | session + enrolled in track (`student_tracks`) | y | OK |
| mvp/export | POST | `getMvpDashboardData` role + preview + audit log | y | OK (verified gate is in the called lib) |
| push/subscribe | POST DELETE | session | n | OK (not traced for subscription ownership on DELETE) |
| quiz/results | POST | none | n | Inert (flag false at `route.ts:7`); would be an open mailer if flipped. Confirmed |
| session-content | GET | session + admin panel role | y | P2 #15 (any track in cookie program) |
| switch-program | GET | session, grants check, program allowlist | y | P2 #13 |
| tutor | POST | session + learner access + daily message cap | y | OK |
| upload | POST | session + admin role, 50MB, active types neutralized, tracks hardcoded `mass,techplus` | y | OK, #14, #24 sibling |
| video | GET | none; only `session-files/` prefix on our Supabase public URL, `..` rejected | n | OK (bucket is public anyway) |
| week-progress | GET | session + admin panel role | y | P1 #11, P2 #15 |
| zoom-frame | GET | none; params sanitized (digits, charset, encodeURIComponent, JSON.stringify) | n | OK, no injection found |
| zoom-signature | POST | session + enrollment + HMAC signing | y | OK |

Unauthenticated AND risky: fde/voice (spends money). Eventbrite claim and quiz/results as noted. Everything else unauthenticated is read-only or inert.

## Server actions

56 `"use server"` files, about 176 exported functions. Gate detection by regex found 128 with a gate helper in body; 48 without. After reading, the 48 split:

- Public by design, no session needed: `apply/*` (4 files), `apply/upload-actions.ts` (extension, MIME, magic bytes, 5MB, random path: good), `events/*` token actions (HMAC or token), `survey/[id]`, `login/*`, `join/[slug]`, `privacy/withdraw` (HMAC token with expiry, timingSafeEqual), `bcc/[slug]/enroll-action`.
- Gated through a local helper the regex missed (false positives): `allowlist/actions.ts` (requireManager + assertTrackInActorProgram), `invites/actions.ts` (`canInvite`), `landing/actions.ts` (`requireLandingManager`), `media/actions.ts` (`requireLibrarian`), `programs/import-actions.ts` (`requireCourseCreator`), `mvp/*` (lib re-checks role and preview), `exam/*` (`requireExamAccess`), `exit-survey-actions.ts` (`requireEnrolledLearner`), `live/actions.ts` (delegates to gated `track/actions`).
- `lib/analytics/shift.ts` is pure math, not an action (the comment is the only "use server" match).

Real gaps (gate present but scope missing, or gate too weak):

| Action | File:line | Untrusted param | Problem |
|---|---|---|---|
| updateStudentAction | actions-students.ts:57 | `field`, `value` | no field allowlist (#7) |
| updateCohortAction | actions-students.ts:233 | `cohortId`, `data` | no program check, mass assignment (#8) |
| addFeedback | actions-misc.ts:583 | `submissionId`, `reflectionId` | cross-program write plus email (#9) |
| deleteAnnouncement | actions-misc.ts:194 | `announcementId` | cross-program delete (#10) |
| getSessionContent, getAllSessionContent | actions-tracks.ts:314,362 | `track`, `weekNumber` | session-only gate (#5) |
| revokeCheckpointAction | instructor/actions.ts:75 | `studentId`, `trackSlug` | unscoped (#16) |
| getPublicSurveyCountsByType, exportPublicSurveyResponsesByType | actions-surveys.ts:106,131 | `surveyType` | requireAdmin only (instructor included), returns full_name and email across all programs, audit logged. Cross-program PII read, P1 if instructors count as untrusted; not scoped by program |
| getResourceOpens | actions-tracks.ts:646 | `track` | requireAdmin, no track scope (low) |
| getActiveAnnouncements | actions-misc.ts:202 | `programSlug` | requireAdmin, no program check (low) |
| getTrackSurveyResponses | actions-surveys.ts:1039 | `trackSlug` | scoped to actor home program only; instructors see all learners incl. zip, DOB (#15) |
| submitProject, submitReflection, markVideoWatched, logResourceOpen | track/actions.ts | `trackSlug`, `weekNumber` | no enrollment check (#17) |

Good practice seen: `resolveProgramForActor` and `assert*InActorProgram` are used by most admin actions; role changes use `canAssignRole`; `getFeedback` has an ownership gate; `requireCapability` blocks mutations during preview. Actions that call `requireAdmin` in `actions-misc/surveys/tracks` all inherit the preview block. Learner actions in `track/actions.ts` do not need it.

Preview coverage: only `requireCapability` family and MVP queries check `isPreviewingAsStudent`. API routes `attendance`, `upload`, `week-progress`, `session-content`, `instructor` do not.

## RLS (supabase/migrations, 129 files)

- 60 tables are created in migrations; all 60 have `enable row level security` (cross-check by name, no table without it).
- Policies with `using (true)` or broad:

| Table | Policy | Roles | Risk |
|---|---|---|---|
| track_completions | "Anyone can view certificates by ID" select true | anon + authenticated | P1 #4 |
| resources | select true | authenticated | P2 #23 |
| program_features | select true | all | config only, low |
| lunch_learns | select/insert/update/delete true | authenticated | dropped by `20260626000000_lockdown_lunch_learns_and_bucket_listing.sql` (good) |

- `students` has a staff-or-own select policy (`20260626120000_students_select_own_or_staff.sql`), with `SECURITY DEFINER` helper and `revoke ... from public`.
- Storage: `session-files` bucket is public-read by design; lockdown migration restricts insert to the user's own `submissions/` folder, MIME allowlist and 50MB. Learner submission files are therefore world-readable by URL (unguessable: user uuid plus timestamp, but not private). `_catch_up.sql` re-creates the older "Authenticated can upload/delete session files" policies; its position in the order versus the lockdown file was not determined (alphabetically `_catch_up` runs first, so lockdown wins on a fresh apply).
- Cannot be determined from the repo: `students`, `cohorts`, `track_features` have no CREATE TABLE in migrations, so their RLS state, columns and grants are unknown. `_catch_up.sql` exists but does not cover them. Live policies on prod may differ from migrations (several tables were created out of band).
- Browser anon client (`src/lib/supabase/client.ts`) is used in two files, `components/submission-form.tsx` and `dashboard/admin/resource-editor.tsx`, for Storage only (`.storage.from`), no `.from(table)` calls. Table RLS matters only through direct PostgREST access with the public anon key (which is how #4 is reachable). Resource-editor uploads from an admin browser to `session-files` rely on the storage policy, which after lockdown allows only the submissions folder, so that path may be broken or relying on the older policy (not verified).

## Secrets and env

- No hardcoded keys found: patterns for Stripe, JWT, AWS, Resend, Slack, GitHub, private keys, Supabase PAT, Google API all returned nothing in tracked files. `.env.local.example` holds names and placeholders only (4 values over 25 chars, all non-secret by name: URL, email lists, from-address).
- `git log --all -- .env .env.local .env.production`: empty, never committed.
- `NEXT_PUBLIC_` vars used: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `VAPID_PUBLIC_KEY`, `SITE_URL`. All correct to expose.
- No client component imports `supabase/server` or reads the service key. Module lacks `server-only` (#25), but it imports `next/headers`, which fails in client bundles anyway.
- Secret fallbacks: `WITHDRAW_SECRET` falls back to a hash of the service key in non-production only and throws in production (`lib/withdraw-token.ts:21`). Event check-in key is derived from the service key (`lib/event-checkin.ts:8`), so rotating the service key invalidates every printed QR. Neither is a default string.
- Zoom meeting passcodes are stored in DB links, not in code.

## Input handling

- Mass assignment: #7, #8; `completeProfile` (`dashboard/actions.ts:51`) builds an explicit patch, safe.
- PostgREST filter injection: three `.or(` templates (`enroll-action.ts:151` timestamp, `whats-new.ts:97` DB slugs, `seed-name.ts:27` auth email with `ilike`, wildcard characters unescaped). No client-controlled string reaches them directly. Low.
- Open redirects: `safeNextPath` (`lib/auth/next-path.ts`) is strict and used in `auth/callback`. `invite/[token]` whitelists `/dashboard/agreement`. `api/switch-program` is the bypass (#13). Callback builds `${origin}${dest}` from `request.url`, fine.
- SSRF: course import fetches only fixed hosts with regex-extracted ids (Google Docs export, Eventbrite API, Pexels); no user URL is fetched. Zoom and Pexels calls are fixed.
- Uploads: `api/upload` size 50MB, active content types forced to octet-stream, no type allowlist (bucket MIME list backs it). `apply/upload-actions` strong. `landing/media` actions allow SVG (#24). Storage paths use random or sanitized names; `api/video` normalizes and rejects `..`.

## XSS sites (`dangerouslySetInnerHTML`)

| Site | Value | Sanitized | Who writes | Verdict |
|---|---|---|---|---|
| dashboard/track/[slug]/[week]/page.tsx:1049 | `briefHtml` from `session_content.description` | no | instructor, TA, admin, AI import | P1 #6 |
| dashboard/track/[slug]/page.tsx:669 | `overviewCopy` from `track.description` (`track_overrides.description`) | no | same | P1 #6 |
| auth/confirm/page.tsx:58 | constant JS string, nonce'd | n/a | code | OK |
| dashboard/layout.tsx:184 | constant JS string | n/a | code | OK |
| admin/events/[id]/qr/page.tsx:56 | `svg` from QR generator | n/a | library output of our URL | OK |
| components/meta-pixel-provider.tsx:17, google-analytics-provider.tsx:14 | analytics snippet with ids | not verified ids come from env only | code/env | OK |

No sanitizer dependency in `package.json`.

## PII in logs

About 55 sites flagged by pattern; reviewed. Real ones: `allowlist/actions.ts:173,221` and `login/actions.ts:196` log learner email; `email.ts` logs `JSON.stringify(error)` from Resend (may echo recipient, not verified); `eventbrite/claim` logs order id. The rest log error messages or ids only. No DOB, phone, parent fields, tokens or whole user objects found logged. `csp-report` logs attacker-controlled strings (log forging only).

## Other notes

- Magic link / OTP: Supabase OTP, `/auth/confirm` interstitial. Invite token: crypto random, no expiry, reusable (#20). Withdraw token: HMAC, expiry, timingSafeEqual (good). Event check-in: HMAC, timingSafeEqual (good). Cron compare is plain `!==` (#19).
- `dev-login`: gated by NODE_ENV=development, fine.
- CORS: no `Access-Control-*` headers anywhere; same-origin only. Good.
- Cookies: `program-slug` and `program-override` are `httpOnly:false` (proxy.ts:80-90, api/switch-program:69 omits `secure`); `preview-as-student` is httpOnly but forgeable (#11). `dev-login` cookie `secure:true` breaks on http localhost but is dev only.
- Public minors' data entry points have no rate limit (apply, join, withdraw, enroll); only survey and event register do.

## Not verified (needs runtime or DB)

- Whether Next exposes action ids for `getSessionContent` and `getAllSessionContent` when no client component imports them (#5 reachability).
- Whether `sendJoinLink` (#3) places `origin` on the token host exactly as login does.
- Live RLS on `students`, `cohorts`, `track_features`, and any prod policy drift from migrations; whether prod still has the permissive older storage policies from `_catch_up.sql`.
- Whether Vercel preview deployments have `CRON_SECRET`, `EVENTBRITE_WEBHOOK_SECRET`, `WITHDRAW_SECRET` set (fail-open exposure).
- Whether Supabase redirect allowlist is irrelevant to #1 (code builds the link itself from `hashed_token`, so it should be; confirm by test).
- Resend error payload contents (PII in logs).
- `push/subscribe` DELETE ownership; attendance upsert behavior under the user-scoped client and RLS.
- `npm audit` / dependency CVEs (out of scope).
