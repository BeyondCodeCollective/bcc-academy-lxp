# Phase 4: missing unit tests

New files only (plus helper `src/test-utils/supabase-mock.ts`). No source, config or dependency changes. All tests are pure (Supabase, next/*, email, fetch mocked).
Final suite: 121 files, 1081 passed + 22 expected-fail (`it.fails` pins), typecheck clean. See `AUDIT/logs/vitest-after.log`.

## Files added
| File | Tests | it.fails |
|---|---|---|
| src/app/login/actions.test.ts | 5 | 2 |
| src/app/bcc/[slug]/enroll-action.origin.test.ts | 4 | 1 |
| src/app/join/[slug]/actions.test.ts | 7 | 2 |
| src/lib/auth/next-path.test.ts | 4 | 0 |
| src/lib/auth/admins.test.ts | 12 | 0 |
| src/lib/roles.test.ts | 8 | 0 |
| src/lib/withdraw-token.test.ts | 11 | 0 |
| src/app/auth/callback/route.test.ts | 7 | 1 |
| src/lib/programs/resolution.test.ts | 9 | 2 |
| src/app/dashboard/admin/actions-shared.test.ts | 16 | 0 |
| src/app/dashboard/admin/actions-authz.test.ts | 14 | 9 |
| src/lib/utils.test.ts | 24 | 1 |
| src/lib/gcal.test.ts | 8 | 0 |
| src/lib/session-days.extra.test.ts | 4 | 0 |
| src/app/api/calendar/event/route.test.ts | 5 | 2 |
| src/app/api/eventbrite/webhook/route.test.ts | 9 | 0 |
| src/app/api/cron/cron-auth.test.ts | 3 | 0 |
| src/app/api/hooks/deploy-check/route.test.ts | 5 | 0 |
| src/app/api/fde/voice/route.test.ts | 6 | 1 |
| src/app/api/week-progress/route.test.ts | 5 | 1 |
| src/app/api/upload/route.test.ts | 6 | 0 |
| src/app/api/quiz/results/route.test.ts | 2 | 0 |

## AUDIT-BUG list (each pinned by `it.fails`; flip to `it` once fixed)
| Sev | Where | Repro | Expected vs actual |
|---|---|---|---|
| P1 | login/actions.ts, join/[slug]/actions.ts, bcc/[slug]/enroll-action.ts | Call server action with attacker `origin` | Emailed sign-in / invite link and redirectTo should use a trusted origin; they embed the caller value (token_hash link to any host). 5 pins. |
| P1 | programs/server.ts:133-137 | Set cookie `program-override=bgc` on apex | Apex should stay marketing for non-staff; cookie is honored, outranks host and x-program-slug. 2 pins. |
| P1 | dashboard/admin/actions-students.ts:93-96 | updateStudentAction with field `program_id` / `is_staff` / `email` | Reject unknown fields; arbitrary column written. 3 pins. |
| P1 | actions-students.ts:233-240 | updateCohortAction on another program's cohort id | Program scope check; none. Also `data` spread allows extra keys. 2 pins. |
| P1 | actions-misc.ts:194, :583 | deleteAnnouncement / addFeedback with foreign id | Scope to actor program; id-only. 2 pins. |
| P1 | actions-tracks.ts:314, :362 | getSessionContent / getAllSessionContent as unenrolled student | Enrollment check; any session suffices, meeting and recording links leak. 2 pins. |
| P1 | api/fde/voice/route.ts:62-64,140-170 | Anonymous GET with text | 401/403; spends ElevenLabs credit, no auth or rate limit. 1 pin. |
| P2 | api/week-progress/route.ts:28-48 | Instructor role GET | Limit to instructor_tracks; returns whole program. 1 pin. |
| P2 | api/calendar/event/route.ts:48 | `uid` with CRLF | Escape/strip; injects iCal properties. 1 pin. |
| P2 | api/calendar/event/route.ts:31 | Unparseable `start` | 400; RangeError 500. 1 pin. |
| P2 | auth/callback/route.ts:599 | token_hash with missing/unknown type | Redirect to /login?error=auth; `authError!.message` throws. 1 pin. |
| P2 | utils.ts:167 | computeCurrentWeek at 8:30pm ET Sunday before a Monday start | Same answer as trackHasStarted (not started); uses UTC midnight so unit 1 shows early. 1 pin. |

Notes (not pinned, deliberate): CRON_SECRET / EVENTBRITE_WEBHOOK_SECRET unset accepts all callers (documented design, passing tests pin it; worth confirming both are set in prod). Eventbrite webhook builds origin from request host, judged safe on Vercel.

## Targets skipped
- Zoom live-join gating: inline in track/[slug]/[week]/page.tsx, untestable without refactor.
- Event check-in HMAC, program priority order, enroll confirmation throttle: already covered by existing tests (event-checkin, programs/server, enroll-action).
- Attendance compute/zoom-sync, certificates idempotency, recording_url blob vs presigned, calendar/[token] feed, quiz/results real path (feature flagged off), seats: not reached within the 8-10 area budget.
- Other crons (sentinel, daily-snapshot, certificates, ta-digest, etc.) share the identical bearer pattern; only zoom-attendance and deploy-check were tested.
