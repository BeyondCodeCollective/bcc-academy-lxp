# MVP Dashboard audit (#1490, goal #1457)

Scope: `src/app/dashboard/admin/mvp/`, `src/lib/mvp/`, `src/app/api/mvp/export`, reached at Admin > Insights > MVP Dashboard. Audit only, no product code changed. Measured 2026-12-05 against prod data (read-only) from a local dev server, signed in as an `is_test` super_admin minted with `auth.admin.generateLink` (no email sent). No Refresh now, no exports, no submits.

Evidence screenshots (390 and 1440, learner names and emails blurred) live on the throwaway branch `lxp-1490-evidence`, not in this PR: https://github.com/BeyondCodeCollective/bcc-academy-lxp/tree/lxp-1490-evidence/docs/ux/mvp-audit-evidence

Effort: S under a day, M a few days, L a week or more. "Taste call" means Fonz should decide, not the fix team.

## Verdict

The dashboard is slow because every page load rebuilds every KPI from raw rows with about 200 sequential database calls, and because the Learners tab repeats a full roster rebuild on every search, sort or page click. It is hard to use because it shows 15 near-identical yellow "data review" cards before any table, repeats one caveat on every number, and stacks three tab rows. And the headline numbers are not safe to show a funder yet: they sit far below simple SQL counts and the doc cannot say why without a definitions review (section 5).

## Top findings, ranked

| # | Finding | Area | Saves or fixes | Effort | Taste call |
|---|---|---|---|---|---|
| 1 | Precompute KPIs instead of recomputing per request | Speed | about 18 to 20 s per Overview/Programs load | L | no |
| 2 | Learners rebuilds the whole roster on every action | Speed | about 5 s per click, repeated several times per load | M | no |
| 3 | Headline numbers do not reconcile with direct SQL | Data | trust | M | no |
| 4 | Overview is an 8,100 px wall of caveats before any answer | UX/Visual | comprehension | M | yes |
| 5 | Commitments tab is a non-persisting placeholder | UX | remove or build | S to remove | yes |
| 6 | Filtered Overview computes everything twice | Speed | up to about 20 s on filtered views | S | no |
| 7 | Three stacked tab rows, two headers, two H1s | Visual | orientation | S | yes |
| 8 | Button styling breaks DESIGN.md | Visual | consistency | S | no |
| 9 | PR #1411 adds more queries and conflicts with main | Code | risk | S to hold | no |
| 10 | Service-role everywhere with hand-rolled auth | Code | security | M | no |

## 1. Speed

Method: Playwright against `pnpm dev`, three runs per tab, warm. A preload patched `fetch` to log every Supabase REST call with its duration, so the counts below are measured, not estimated. Caveat: dev mode, laptop to Supabase East. Per-call latency from Vercel East is lower, so production totals will be smaller but the call count is the problem, not the latency.

| Tab | Server time (document GET) | DB calls per load |
|---|---|---|
| Overview | 23.1 s, 20.8 s, 20.9 s (25.3 s with call logging) | 207 |
| Programs | 22.3 s, 20.7 s, 19.7 s | 201 |
| Learners | 2.2 s for the shell, then about 5.0 to 5.7 s per server-action POST; 13 POSTs seen across 2 loads | not isolated |
| Commitments | about 2.3 s, static shell, no data | none of its own |

Calls per Overview load by table: `student_tracks` 47 (6.9 s summed), `attendance` 42 (5.8 s), `track_overrides` 35 (5.5 s), `session_content` 30 (4.1 s), `survey_responses` 13 (2.0 s), `mvp_attendance_reviews` 11 (1.4 s), `students` 8, `programs` 6, others under 5. Summed latency is about 28 s, wall time about 21 s, so the work is mostly serial.

### Causes, ranked by seconds saved

1. **Per-offering loop with awaits inside, no precompute (about 18 to 20 s).** `src/lib/mvp/queries.ts:402` loops over each of the 15 offerings and, inside the loop, awaits roster pages (`:97` cursor of 500), attendance in batches of 100 (`:160`), missing-enrollment check (`:435`), submissions/reviews/signal evidence (`:481`), survey outcomes (`:514`), and conditionally `resolveScopeTrackSlugs` (`:426`). That is about 13 round trips per course. Only the early `prefetched` block at `:334` is parallel (`mapLimit`). Fix: one batched read per table across all offerings (`student_tracks` and `attendance` filtered by program, grouped in memory), and write the result to a snapshot. `analytics_daily_snapshots` cannot serve this: it holds only `total_accounts`, `active_1d`, `active_7d`, `video_views_total` per program per day (written by `/api/cron/daily-snapshot`). Add an `mvp_kpi_snapshots` table (migration, needs an owner) filled by that cron and by an explicit refresh, and have the page read one row. Overview then loads in well under 1 s and "Last refreshed" becomes true instead of "now".
2. **Course config re-read per course (about 4 to 5 s).** `track_overrides` is hit 35 times and `session_content` 30 times for 15 courses (`queries.ts:273,346,352` and the paginated loop at `:385`). One `in()` read each, outside the loop, removes about 60 calls.
3. **Learners recomputes everything per interaction (about 5 s each).** `getMvpLearnersData` (`src/lib/mvp/learner-queries.ts:130`) loads the full roster (`loadLearnerRoster`), session context, activity and attendance for all learners, evaluates check-ins, filters, and only then slices 25 rows. Search, sort, page, chart click and filter each call it again via `searchMvpLearners` (`learner-actions.ts`). `ConnectedLearnerDirectory` fires on every `requestKey` change (`connected-learner-directory.tsx:38`). Fix: compute the evaluated roster once per filter set (cache by user and filter, or snapshot), and make sort and page cheap. Open question: part of the repeated POSTs may be React strict mode in dev, so count POSTs on a preview deploy before promising a number.
4. **Filtered Overview does the work twice or more (up to about 20 s).** When any filter is set, `page.tsx:84` starts `refreshMvpOverview()` (which itself runs `getMvpDashboardData({})` and the filtered one, `overview-actions.ts:13`) and then `page.tsx:87` runs `getMvpDashboardData` again. Unfiltered snapshot, filtered data and the page's own load are three full computations. Fix: share one unfiltered result, compute filtered once.
5. **Duplicate pure computation (small, CPU only).** `calculateMvpCoursePerformance` and `calculateMvpCompletion` run twice per course (`queries.ts:498-499` and `:527`, `:546`). Cheap to fix, not a seconds win.
6. **Programs tab loads everything Overview does.** `includeCohorts` adds 15 `cohorts` calls (`page.tsx:87`). Programs and Overview are the same data in two tabs, so merging them (section 3) removes a whole 20 s load.

Also: the page is dynamic with no cache layer (`grep` finds no `unstable_cache`, `revalidate` or `cache(` in `page.tsx` or `queries.ts`).

## 2. Visual (impeccable critique and audit against DESIGN.md)

Register is product/operate: scanability and consistency beat expression. Screenshots: `overview-1440.png`, `overview-390.png`, `programs-*`, `learners-*`, `commitments-*`.

- **Refresh now is electric green with blue text** (`mvp-overview.tsx`, `bg-[#E5F701] text-primary`). DESIGN.md:224 says `#E5F701` never appears hardcoded on a program surface (use `var(--signal)`), and :108 says green is filled shapes only, never text on white. Blue text on that yellow also reads poorly. It is the loudest button on the page for the least important action. S, no taste call: remove hardcoded hex.
- **Three filled pill buttons in a row** (Refresh now, Export CSV, PDF mini-report) with `[&_button]:font-bold` forced on the whole page. Two identical primary blues plus a yellow means no clear primary action. Proposal: one Export menu (CSV, PDF), Refresh as a quiet text button with the as-of time beside it. S, taste call.
- **Three stacked tab rows plus a fourth in-page filter.** Admin tabs (Courses, People, Analytics, MVP Dashboard), then the Insights strip, then the MVP sub-tabs (Overview, Programs, Learners, Commitments). On 390 the sub-tab bar clips at "Com". MVP also appears in the top row and the Insights strip (`admin-top-tabs.tsx:56`, `section-tabs.tsx:13`). S to M, taste call.
- **Two headers on one page.** The component header says "Impact overview" while the Programs tab uses `MvpHeader` with "MVP Dashboard / Program and Learner Performance" at `text-3xl`, and Learners/Commitments use a third pattern (`text-2xl` in `page.tsx`). H1 size and wording change per tab. S.
- **Blue card titles and uneven type.** KPI labels use `text-primary-hover` (blue) inside `text-black` cards, section headings mix `text-xl`, `text-sm font-semibold` and `text-xs uppercase tracking-widest`. The mvp components use no `text-micro` ramp tokens from DESIGN.md (0 uses) and 18 direct blue/primary text classes. M.
- **"Partial total" plus a paragraph on every KPI.** Each of five numbers carries "Partial total. Evaluated 14 of 15 courses. 1 not yet evaluated. Includes only courses with sufficient evidence; the full total is not yet known." The same caveat five times pushes the tiles to about 220 px each and makes numbers look unreliable. Proposal: one footnote under the grid, per-tile only a small "14 of 15 courses" chip. S, taste call.
- **KPI data review is a wall.** Fifteen yellow cards, each repeating "Active count unavailable: Missing approved assignment/attendance policy mapping" and "Completion count unavailable: Not all required sessions have occurred", about 4,000 px on desktop, 11,435 px total page height at 390. This is a backlog for staff, not a funder view. Collapse to "15 courses need data review (n missing policy, n awaiting completion)" with an expandable list, or move it to Platform health. M, taste call.
- **Overflow and density.** Program performance table is cut off at 1440 (last column truncated), and Learners rows are about 280 px tall at 1440 because every cell repeats the course name; the Action column is clipped. M.
- **Empty and placeholder states shown as content.** "Chart data unavailable", "Chart hidden to protect small groups", "Sessions held: dash", "Layout preview" badge. Fine as defensive states, but with no live data they fill the first screen.
- **Contrast and tap targets.** Not measured with a tool. Buttons use `min-h-11` (good). Yellow with blue text is the likely contrast failure; verify with a checker.

## 3. UX

Question each tab answers, and whether it does:

| Tab | Question | Answers it? |
|---|---|---|
| Overview | How many people did we serve, start, complete? | Partly. Numbers are labeled partial and below SQL (section 5). The data-review wall buries the table. |
| Programs | How is each program or course doing? | Duplicates the Overview "Program performance" table; adds cohorts. |
| Learners | Who is at risk? | A 211-row PII roster. Overlaps the People tab and Analytics. Super-admin only. Slowest tab. |
| Commitments | Did we deliver what we promised funders? | No. Placeholder UI, nothing persisted (`commitment-groups.tsx`, "Layout preview", "will not be saved after a refresh"; `commitment-summary.tsx` shows three dashes). |

Duplication with Analytics: enrollment and completion counts, cohort survey outcomes and demographics all appear in Analytics/Insights too. I did not diff the two surfaces number by number, so the fix team should confirm which one is the source of truth before merging anything.

What a funder or Fonz needs on one screen: people served (enrolled), started, completed, with the as-of date and scope; a per-program table (enrolled, started, completed, attendance); who we serve (age, income, location); and one line saying how many courses are not yet measurable.

Proposed structure (taste call):

1. **One page, "Impact".** Four numbers, one footnote, program table, demographics. Export menu top right. Filters collapse behind a "Filter" button instead of a 340 px column.
2. **Data gaps** becomes a single count linking to a drawer or to Platform health.
3. **Learners** moves under People (or Analytics) as a filtered view of the existing roster, not a fourth MVP tab.
4. **Commitments** is removed until there is a table behind it. Build it as a real feature (DB table, owner, target, actual from a KPI) or leave it out. A tab that discards input erodes trust.
5. **Programs** is merged into the Impact table (row expands to cohorts).

Result: one tab row fewer, one page instead of four, and the funder screen fits in about two scrolls instead of eight.

## 4. Code

- **One 650-line function.** `getMvpDashboardData` (`queries.ts:51` to `:700`) mixes authorization, program resolution, course config, I/O, calculation and presentation (about 20 metric definition paragraphs inline). It cannot be tested in parts or cached. Split into load (batched), compute (pure), present.
- **Volume.** 13,400 lines across `src/lib/mvp` and the route (including `queries.test.ts`, 1,399 lines) and 17 markdown design docs inside the source folder (1,363 lines: `PRIVACY.md`, `LEARNER_DATA_AUDIT.md`, `DASHBOARD_BACKEND_PR.md` and others). PR-description docs (`REPORTS_UI_PR.md`, `DASHBOARD_BACKEND_PR.md`) do not belong in `src`; move useful ones to `docs/`, delete the rest. S.
- **Service role for everything.** Every loader uses `createServiceClient()` (`queries.ts:227`) and re-implements row scoping in code (`allowedTrackSlugs`, `effectiveRoleInProgram`). One missed filter is a cross-program leak and RLS gives no second line of defense. Positive: privacy suppression for small cells (`isSmallMvpCount`, `MVP_SUPPRESSION_REASON`) and learner-view auditing (`auditMvpLearnerView`) exist. Recommend an authorization test matrix (super_admin, admin, instructor, staff grant, preview-as-student) against the loaders. M.
- **PII exposure.** The Learners server action returns names, emails and per-learner milestone timestamps to the browser. It is gated to `super_admin` in `learner-actions.ts` and audited, which is right. The export route (`src/app/api/mvp/export/route.ts`) should be reviewed for the same gate; I did not run it. Commitments allows `admin`, other tabs do not (`page.tsx`), an inconsistency to settle on purpose.
- **Unbounded reads.** Rosters and attendance are read in full with cursor loops, deliberately ("a lower response limit must not look like a complete roster"). Correct, but it is the source of the call volume and grows with learners. Snapshotting fixes both.
- **Error handling.** The Learners action swallows every error into one generic message with no logging (`learner-actions.ts`, bare `catch {}`), so failures are invisible in production. `page.tsx` rethrows non-suppression errors to `error.tsx`, which is fine. Add server-side logging. S.
- **Course config.** `getMvpOfferingActiveConfig(program.slug, row.courseSlug)` and signal policies key rules off program and course slugs (`src/lib/mvp/active-config.ts`), which conflicts with the "DB-driven, no TS course configs" rule in CLAUDE.md and is why 15 of 15 courses show "Missing approved assignment/attendance policy mapping". Every new course needs a code change before it can be measured. M, and a prerequisite for the numbers being complete.
- **Formatting.** `page.tsx` mixes 4-space indentation with the repo's 2-space style and has trailing whitespace on an import line. S.
- **Tests.** Many unit tests exist per module. Names such as `workspace-layout.test.ts` and `dashboard-copy.test.ts` suggest layout and copy assertions, which are brittle. I did not read them, so confirm they assert behavior before relying on the count.

### PR #1411 (intern, open, 2,628 additions, 176 deletions)

What it changes: adds a self-paced "active" calculation (`self-paced-active*.ts`), `missing-enrollment.ts`, `delivery-review.ts`, `kpi-coverage.ts` and `kpi-data-review.ts` (the source of the review cards), a migration `20261130010000_mvp_attendance_two_stage.sql`, a new admin page `src/app/dashboard/admin/attendance-reviews/`, a Playwright attendance suite, and edits to `queries.ts` (+104/-29) and the Overview components.

Why it matters here: it adds more per-course queries inside the same serial loop (worse for finding 1), adds a new top-level admin page while main just retired Attendance reviews (`318403fd`, #1487), and carries a migration that needs a named prod owner. Recommendation: hold it (already marked held) and rebase onto the fixed loader rather than merging first.

## 5. Data correctness (read-only SELECTs against prod)

Direct SQL used the same exclusions as the dashboard (`role = student`, not `is_test`, not `is_staff`). The dashboard shows four headline numbers; the table compares them with simple counts.

| Dashboard says | Direct SQL says | Reading |
|---|---|---|
| Unique learners started: 82 (14 of 15 courses evaluated) | 222 real learners with week 1, session 1 attendance in any course; 254 with any attendance; 414 enrolled | Dashboard is about 37% of the naive count. |
| Learners with a course completion: 22 (4 of 15 courses evaluated) | 111 distinct learners with a `track_completions` row (118 rows) | Different definitions (80% attendance across a fully delivered schedule vs certificate issued), but a funder reads "22 completed" against 111 certificates. |
| Course portfolio: 15 | 48 `track_overrides` rows, 39 `hidden_courses` rows | Not reconciled. Count depends on which hidden and TS-config courses are included. |
| Learners tab: 211 matching learners | 414 distinct enrolled real learners | The tab covers a subset of enrollments. Scope is not stated on the page. |

What I can and cannot say: the gaps are partly by design (the dashboard counts only courses with a verified start mapping, and completion only after all sessions are marked held), and the "Partial total" label says so. But as a funder number, 82 started against 222 observed week-1 attendees is a 2.7x understatement, and the cause I can confirm is missing policy mapping on all 15 courses. I did not isolate which courses account for the gap, and my SQL is a proxy, not the dashboard's exact rule. Fix: for each headline, publish a one-line definition with a reconciliation query, run it in CI against a fixture, and show the SQL-comparable count next to the conservative one until the mappings are complete.

## Suggested order for the fix team

1. Reconcile headline definitions with Fonz (finding 3), because it decides what the page is for.
2. Batch and snapshot the loader (findings 1, 2 and 6), with `mvp_kpi_snapshots` and the cron.
3. Cache the Learners roster or move it under People (finding 3 in speed, and UX item 3).
4. Collapse the data-review wall, one caveat footnote, one Export menu, one header, one tab row (visual and UX items; all taste calls).
5. Remove Commitments or build it for real.
6. Authorization test matrix, logging in the learner action, move docs out of `src` (code items).
7. Rebase PR #1411 last.
