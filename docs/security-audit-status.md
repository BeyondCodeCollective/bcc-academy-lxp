# Security audit status (goal #1415)

Last updated 2026-12-12. The audit report's security section (`AUDIT/REPORT.md` section 6) is held back from this repo and tracked privately, so this checklist is rebuilt from merged PRs, closed issues, the public audit files, and a fresh review of the public endpoints. Items marked "confirm" come from older notes and need checking against the private report.

## Findings

| Finding | Severity | Status |
|---|---|---|
| `program-override` cookie trusted without entitlement | P1 | Fixed, #1444 / #1414 |
| `track_completions` and `attendance` RLS reads too broad | P1 | Fixed, #1450 / #1453 |
| `zoom-signature` minted for any meeting number | P3 (P3-02) | Fixed, #1290 |
| Strict CSP (nonce + strict-dynamic) | P3 (P3-01) | Report-only live, #1290. Enforcing it is open: needs a week of clean `[csp-report-only]` logs first |
| Unthrottled public server actions: course enroll (`/bcc/[slug]`), generic apply submit, apply file upload, event self check-in | P2 | Fixed in this PR (per-IP cap, `src/lib/rate-limit-action.ts`) |
| Public apply forms (security-plus, home-for-summer, sbft) | P2 | Already covered: they go through `savePublicSurveyResponse`, which is capped |
| Events register, quick register, public events feed, Eventbrite webhook and claim, login, join, public survey, tutor | P2 | Already rate limited |
| Slack events and interactions | P2 | Signature verified; no change |
| API routes without a session check (`dev-login`, `video`, `csp-report`, `quiz/results`) | n/a | Reviewed. `dev-login` is dev-only, `video` is locked to the `session-files/` bucket, `csp-report` caps body at 8 KB, `quiz/results` is switched off by constant. Accepted |
| `students` table broad-read RLS | P1 (confirm) | Open. Older notes say an own-row-plus-staff policy is safe; needs the schema baseline (below) and a migration Fonz applies |
| Unauthenticated `session_content` read | P1 (confirm) | Open. Older notes say fixed by a later RLS pass; confirm against prod |
| CAPTCHA on public forms | P3 | Built, ships dark. Cloudflare Turnstile (invisible, preferred) or hCaptcha, verified server-side. Live once Fonz sets `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` in Vercel and redeploys; either unset = no widget, no check. Covers login, join, camp email, BCC event step 1 and the full event form |
| Marketing consent on public forms | P2 | Decided 2026-12-15: signing up is not consent. Unticked checkbox on public sign-up and registration forms; nothing syncs to Mailchimp or a CRM without it; under-18 needs guardian consent. Built, see `docs/design/contacts-hub.md` |
| Leaked-password protection toggle in Supabase Auth | P3 | Open. Dashboard setting, Fonz |
| In-memory rate limiter resets per instance | P3 | Accepted for now. Upgrade to a shared store (Upstash) if abuse appears: needs a paid service |
| No reproducible schema (`students`, `cohorts`, `track_features`, `sessions` lack `CREATE TABLE`) | Process | Open. Needs `supabase db dump --schema-only` from prod, which needs credentials |

## Tests in CI

| Suite | Workflow | Runs on PRs | Blocks merge |
|---|---|---|---|
| Typecheck, vitest unit tests, US English guard | `ci.yml` job `check` | Yes | Yes (required) |
| PR description format | `pr-description.yml` | Yes | Yes (required) |
| Playwright e2e against a local Supabase stub | `tests.yml` job `e2e` | Yes | No |
| RLS assertions on a scratch Postgres | `tests.yml` job `rls` | Yes | No |
| Model evals | `evals.yml` | No (costs money) | No |
| `tests/smoke`, `tests/qa`, `tests/attendance` | none | No | No. They hit real or prod-like targets by design |
| `pnpm lint` | none | No | No. Heap crash and about 185 existing errors |

Recent `tests.yml` runs are green, so the two jobs can be made required. That is a branch protection change, listed for Fonz below.

## Needs Fonz

1. Make `e2e (local stub)` and `rls (local Postgres)` required checks on main (repo settings, or `gh api` on the branch protection). The two suites have been green on every recent PR.
2. Confirm the two "confirm" rows above against the private audit report.
3. The Supabase leaked-password toggle. (CAPTCHA provider decided 2026-12-15: Cloudflare Turnstile.)
4. A prod schema dump for the RLS baseline.
