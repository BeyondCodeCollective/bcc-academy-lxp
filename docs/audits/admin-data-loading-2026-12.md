# Admin data-loading audit, December 2026

Principle (Fonz, 2026-12-06): each admin page loads only what is on screen, and a count when only a number is needed. Learner names and emails are not shipped to the browser unless they are shown. Simplicity first.

This audit is read-only. No app code changed. People is excluded (rebuild in flight on `feat/people-search-first`).

## How this was done

Read the query sites under `src/app/dashboard/admin/**`, the `src/lib` loaders they call (`analytics/`, `mvp/`, `admin/`, `insights-data.ts`), and the staff-facing parts of `src/app/dashboard/**`. Row counts and payload sizes come from read-only PostgREST calls (counts via `Prefer: count=exact`, sizes from serialized JSON length), run against prod on 2026-12-06. No PII was printed.

Limits of this pass: I traced what is fetched and where it is passed. I did not open every client component to confirm that each shipped field is rendered or only used for export. Rows marked "unverified" say so. Learner-facing pages (`/dashboard/track/**`, the learner home) are scoped to one user and were skipped.

## Today's volumes (prod)

| Table | Rows |
|---|---|
| students | 474 (catalyst 204, bgc 156, forte 73, rest under 25) |
| student_tracks | 511 (biggest course: ai-literacy, 79 learners, 12 weeks) |
| attendance | 1,054 |
| submissions | 116 (about 298 KB serialized, about 2.6 KB per row) |
| week_progress | 282 |
| survey_responses | 397 (about 531 KB) |
| public_survey_responses | 183 (about 255 KB) |
| activity_events | 38,462 (only 98 are `resource_open`) |
| landing_signups / invites / allowlist | 293 / 736 / 781 |

A students row as the admin page selects it is about 393 bytes.

## Ranked findings (worst first)

| # | Page | File:line | Rows today | Bytes today | PII shipped | Suggested fix |
|---|---|---|---|---|---|---|
| 1 | Admin home and every course tab: all program members are fetched and passed to the client | `admin/page.tsx:336-339`, `:1016` (`<AdminTabs students=...>`) | 204 (Catalyst), 156 (BGC) | about 80 KB for Catalyst, plus enrollments | **Yes**: name, email, zip, state, date of birth for every member, whether or not they are on screen | Home tab: counts only (`head: true`). Course tab: fetch only the learners enrolled in the open course. Drop zip, state and DOB from this select; load them only for the export that needs them. |
| 2 | Course view filters the full program roster in the browser | `admin/track-view.tsx:155-162` | 204 in, 79 used at most | same as #1 | Yes (same payload) | Server filters by `student_tracks.track_slug` before the prop is built. The client stops filtering a full set. |
| 3 | Analytics dashboard learner list | `admin/actions-analytics.ts:38-40, 392`, used at `analytics-dashboard.tsx:449` | one row per learner in scope | grows with enrollment | **Yes**: zip, state, date of birth, age, email, name per learner | The CSV is the only visible use I found. Build the export on click (server action returning the file), do not ship the rows with the page. Unverified for the on-screen table. |
| 4 | Student work tab: every submission in the program, no limit, `select *` plus student join | `admin/actions-misc.ts:55`, loaded on mount at `student-work-tab.tsx:29` | 116 | about 298 KB | Yes: name and email per row | Select only displayed columns, page at 25 with "show more", filter by course on the server (the course filter exists but "all" loads everything). Submission text and file lists load when a row opens. |
| 5 | Survey responses with learner identity joined in | `admin/actions-surveys.ts:773, 875, 1061` | 397 auth + 183 public | about 531 KB + 255 KB across surveys | Yes: first name, last name, email, zip, DOB joined on every response | Aggregates (counts, distributions) computed on the server. Per-response identity only on drill-down or export. Unverified which of these reach the browser unchanged. |
| 6 | Progress sub-tab (the known suspect) | `admin/progress-tab.tsx:103-114`, `admin/actions-progress.ts:31-40` | 79 learners x 12 weeks = 948 cells at most | small (week numbers only, a few KB) | No new PII; it reuses the roster from #1 | Narrower than the brief assumed: it is already scoped to one course (`track_slug`), not the whole program. The real cost is rendering every learner row with no cap. Search-first or cap at 25 plus "show more"; it gets better for free once #1 and #2 are fixed. |
| 7 | Landing signups panel: four tables each read up to 5,000 rows | `admin/landing-signups/signups-panel.tsx:85-95` | 293 + 736 + 781 | about 295 KB read | Yes: email and name | The 5,000 is a ceiling, not what is on screen. Page the table, show counts in the header from `head: true` queries. Unverified how much reaches the client. |
| 8 | Platform analytics reads whole tables to roll them up | `lib/analytics/platform.ts:144-217` (students, enrollments, attendance, submissions, reflections, survey responses, all paged to completion) | roughly 2,700 rows combined | server only, nothing shipped | No | Fine today. Counts that are only counts should use `head: true` (the file already does this for `activity_events`). Move the rest into SQL aggregates or the daily snapshot table (1,113 rows) before volume grows. |
| 9 | Allowlist and invite actions read every student email to dedupe | `admin/allowlist/actions.ts:67`, `admin/invites/actions.ts:71` | 474 | about 17 KB, server only | No | Query only the candidate emails with `.in("email", batch)`. |
| 10 | Resource-open lookups | `admin/actions-tracks.ts:540-545, 605-610` (limit 5000), `admin/actions-analytics.ts:267` (paged) | 98 matching events | under 20 KB today | No | Fine. The 5,000 cap is generous; filter by course and week in the query, which it mostly does. |
| 11 | Instructor page reads every reflection response and flag for its tracks | `admin/instructor/page.tsx:55-79` | 1 reflection | tiny | Yes: names and emails for the instructor's own learners (shown) | Fine. Watch `reflections.responses` (jsonb) as it grows. |
| 12 | Exams, assessments, agreements pages | `admin/exams/page.tsx:49`, `admin/assessments/page.tsx:21`, `admin/agreements/page.tsx:48-94` | 24, 2, under 100 | tiny | Yes, but shown on the page | Fine, each is filtered to its own exam, program or survey. |
| 13 | MVP surfaces | `lib/mvp/*.ts` (`limit(500)` loops, 500-row pages) | paged | server only | No | Already paged. This is the pattern to copy. |
| 14 | Events and registrations | `admin/events/page.tsx:36` (limit 200), `admin/registrations-panel.tsx:22` (limit 500) | small | small | Registrations show emails | Fine. |
| 15 | Locations rollup | `lib/admin/locations-data.ts:56` | 474 | server only | No (zip rolled up before it leaves) | Fine. A SQL `group by` would be cleaner but there is no user-visible cost. |

## Top five offenders

1. Admin page roster fetch with PII on every program view (#1).
2. Client-side filtering of that roster per course (#2).
3. Analytics learner list carrying zip, state and DOB (#3).
4. Student work tab loading every submission uncapped (#4).
5. Survey response queries joining learner identity (#5).

Progress (#6) is not the worst offender. It is bounded by course; it gets worse only through #1 and #2.

## Cheapest order to fix

Fix #1 and #2 together in `admin/page.tsx`: they are one change (fetch by enrolled course, counts on home) and remove the PII payload from most admin views. Then #4 (paging plus lazy detail), then #3 and #5 as export-on-demand. The rest need no work now.
