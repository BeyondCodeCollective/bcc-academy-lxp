# MVP offering readiness audit (Refs #1656)

Status: second pass, with read-only production aggregates (2026-12-21). Nothing here is an approved policy, and nothing here changes dashboard behavior.

## What this is and what it is not

Issue #1656 asks for a per-offering matrix for the December 14 Impact dashboard snapshot (20 offerings, including the canceled lab). The first pass (PR #1839) could only name 10 offerings from the repo. This pass identifies all 20 from production and adds aggregate counts.

- **How the 20 were identified.** The dashboard builds one row per program and course pair (`queries.ts`, around lines 140 to 170): every `track_overrides` course, plus static program config, minus global `hidden_courses`. In production project `qrtvbclbrumsrwbugvrr`, exactly 20 non-hidden, non-archived course rows exist. That matches the snapshot count, but the snapshot itself is still not in the repo, so the match is by count and not by name list. Fonz or the snapshot owner should confirm the 20 below are the same 20.
- **Production access.** SELECT only, through the Supabase MCP, on 2026-12-21, approved by Fonz. Aggregate counts only. No learner names, emails or per-learner rows were read into this document, the PR or logs.
- **Counting scope.** Counts are all-time as of the read, not limited to the December 14 date. Enrolled counts are shown twice: raw, and excluding `is_staff` and `is_test` students (the dashboard's learner exclusion).

Vocabulary: **Verified** means shown by production aggregates (or code or tracked config in this repo at commit `a8ae9bb7`). **Blocked** means it needs a decision or data not available. **Unknown** means no evidence either way, and is never a zero. A zero in the table is a real count from a query that ran. **Proposed** means a suggestion for Programs; it is not approved.
## Production totals per offering

Columns: Enr = enrolled (raw / excluding staff and test). Att = attendance rows (distinct learners). WP = `week_progress` rows. Cmp = `track_completions` rows (each also has a certificate id). Act = `activity_events` rows. SC = `session_content` rows (configured sessions). Linked cohorts and `sessions` rows are 0 for every offering (verified): no offering has a `cohorts` row, so cohort id cannot separate any of them.

| # | Program | Course slug | Start | Enr | Att | WP | Cmp | Act | SC |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | atg | `network-plus-btg` | 2026-07-01 | 2 / 2 | 29 (2) | 0 | 0 | 130 | 26 |
| 2 | beyond-code-centers | `field-ready-south-fulton` | 2027-01-25 | 0 / 0 | 0 (0) | 0 | 0 | 1 | 8 |
| 3 | bgc | `build-your-world-cyberdeck-workshop-series` | 2026-09-09 | 22 / 21 | 40 (22) | 0 | 0 | 462 | 3 |
| 4 | bgc | `she-s-built-for-this-leadership-stem-and-confidence` | 2026-09-26 | 26 / 24 | 139 (23) | 0 | 0 | 59 | 7 |
| 5 | bgc | `https-bccacademy-io-events-black-girls-code-bay-area-holiday-party-register` | 2026-12-12 | 0 / 0 | 0 (0) | 0 | 0 | 0 | 0 |
| 6 | catalyst | `comptia-security` | 2026-07-13 | 14 / 13 | 226 (17) | 7 | 13 | 2659 | 21 |
| 7 | catalyst | `mass-secplus` | 2026-07-22 | 17 / 17 | 32 (10) | 1 | 3 | 341 | 8 |
| 8 | catalyst | `home-for-summer` | 2026-08-07 | 23 / 23 | 115 (25) | 7 | 20 | 995 | 6 |
| 9 | catalyst | `mass-fall-2026` (Cohort 1) | 2026-08-29 | 11 / 11 | 53 (12) | 4 | 8 | 1191 | 8 |
| 10 | catalyst | `mass-sept-2026` (Cohort 2) | 2026-09-26 | 12 / 12 | 45 (10) | 1 | 6 | 578 | 8 |
| 11 | catalyst | `exam-prep-network-study-group` | 2026-10-13 | 5 / 5 | 2 (2) | 0 | 0 | 64 | 4 |
| 12 | catalyst | `catalyst-labs-nov19` (AI Fundamentals) | 2026-11-19 | 42 / 41 | 14 (14) | 1 | 0 | 521 | 1 |
| 13 | catalyst | `catalyst-labs-dec8` (AI Fundamentals) | 2026-12-08 | 10 / 10 | 2 (2) | 0 | 0 | 28 | 1 |
| 14 | catalyst | `field-ready-lab` (canceled lab) | 2026-12-14 | 0 / 0 | 0 (0) | 0 | 0 | 5 | 1 |
| 15 | catalyst | `field-ready-invited-only` | 2027-01-22 | 0 / 0 | 0 (0) | 0 | 0 | 0 | 0 |
| 16 | catalyst | `beyond-ready` | none set | 0 / 0 | 0 (0) | 0 | 0 | 4 | 0 |
| 17 | field-ready | `field-ready-staff-cohort` | 2026-11-09 | 4 / 3 | 64 (24) | 6 | 0 | 1065 | 5 |
| 18 | field-ready | `beyond-the-music` | 2026-11-09 | 0 / 0 | 0 (0) | 0 | 0 | 0 | 1 |
| 19 | field-ready | `intro-to-ai-fluency-executive-action` ("Understanding the AI Landscape") | 2026-12-08 | 1 / 1 | 1 (1) | 0 | 0 | 9 | 1 |
| 20 | forte | `ai-literacy` | 2026-06-15 (self-paced) | 80 / 80 | 0 (0) | 235 | 16 | 2084 | 1 |

All figures above are **Verified** (production aggregates). Completions equal certificates in every row (every completion has a certificate id).

### Surveys (completed responses from currently enrolled learners, by survey)

Only surveys that code maps to the course through `appliesToTracks` count toward the dashboard's survey metric (finding 4). Survey types not mapped by code are listed as "unmapped, not attributed". Zeros here mean the query found no completed response from the roster.

| # | Mapped surveys (verified mapping in code) and completed learners | Unmapped responses seen, not attributed |
| --- | --- | --- |
| 3 cyberdeck | pre 8; post 0 (post is mapped, no completed responses found) | none |
| 8 home-for-summer | hfs-impact-survey 14 | hfs-pre-survey 21, application 22 |
| 9 mass-fall-2026 | pre 6, post 2 | agreement 6, intake 6 |
| 10 mass-sept-2026 | pre 12, post 2 | agreement 12, intake 12 |
| 12 catalyst-labs-nov19 | pre-survey-spring-2026 19, catalyst-labs-post 8 | intake 26 |
| 13 catalyst-labs-dec8 | pre-survey-spring-2026 3, catalyst-labs-post 0 | intake 4 |
| 17 staff cohort | staff pre 4, staff post 0 | none |
| 6, 7, 11 Security+ family | **Unknown**: no `appliesToTracks` mapping confirmed in code for `comptia-security-pre`, `security-plus-midpoint`, `security-plus-post` | roster responses exist (for example pre 12 on row 6, 15 on row 7) |
| 1 Network+ | **Unknown**: mapping for `network-plus-post` not confirmed | mid-program-spring-2026 2, intake 1 |
| 4 She's Built For This | **Unknown**: no mapped survey found; the application survey is not course-mapped | no responses from roster found |
| 20 Forte | **Unknown**: no mapped survey found | intake 4, learn-more 1 |
| 2, 5, 14, 15, 16, 18 | No roster, so no learner survey result is possible (0 enrolled) | n/a |

Event-backed pieces (production `events` table): the Bay Area Holiday Party event (open, 2026-12-12) has 13 registrations, 17 attendee rows and 0 event survey responses. Beyond the Music (closed, 2026-11-09) has 0 registrations, 0 attendee rows and 0 survey responses. Eventbrite orders are 0 for both. Attendee rows exceeding registrations (17 against 13) is unexplained and stays **Unknown**.

## Data quality observations (verified counts, cause unknown)

- Attendance learners can exceed the enrolled roster: staff cohort has 24 attending learners against 4 enrolled (row 17), Security+ 17 against 14, Home for the Summer 25 against 23. Cause (unenrolled, moved, or cross-enrolled learners) is **Unknown**. The dashboard counts attendance only for current roster members, so these rows are not part of its totals.
- Row 20 (Forte) has 0 attendance rows and 235 `week_progress` rows: consistent with self-paced delivery, not with a live-attendance rule.
- Rows 2, 5, 14, 15, 16, 18 have no enrollment at all. The dashboard cannot compute participation, attendance or survey rates for them, and must show Unknown or Not applicable, never 0%.
- Row 14: the production course name carries a cancellation prefix, 0 enrolled, 0 attendance, 5 activity events, 1 configured session. This answers part of Q1 below.
- Row 16 (Beyond Ready) has no start date, so it cannot overlap any date window (undated offerings are excluded by `queries.ts`). Whether it appears in the Dec 14 snapshot depends on a no-date-filter view. Treat its membership in the 20 as unconfirmed.
- Row 12 has 14 attendance rows and 1 `week_progress` row with 0 completions: a single-session lab, so a missing completion record is expected, not a defect. Whether labs should issue completions is a Programs question.
- Cohort 1 and Cohort 2 (rows 9 and 10) are distinct slugs in production, so finding 2 below does not block them from each other. It still applies where one slug serves several cohorts.

## Per-offering status

Each cell reads Verified, Blocked (with next step) or Unknown. Rules are proposed unless marked approved. No rule is active in code (finding 1), so flags are Not evaluated for every row.

| # | Enrollment and attendance | Flags | Surveys | Participant activity | Next step and owner |
| --- | --- | --- | --- | --- | --- |
| 1 Network+ | Verified (2 enrolled, 29 rows) | Blocked: no signal policy | Unknown: mapping unconfirmed | Blocked: cohort rule not approved | Programs sign-off sheet |
| 2 South Fulton | Verified: 0 enrolled, starts 2027-01-25 | Not applicable yet | Not applicable: no roster | Not applicable: no roster | Confirm it belongs in a Dec 14 view (future start). Programs |
| 3 Cyberdeck | Verified (22 / 21, 40 rows) | Blocked | Verified (pre 8, post 0) | Blocked | Rule sign-off. Programs |
| 4 She's Built For This | Verified (26 / 24, 139 rows) | Blocked | Unknown: no mapped survey | Blocked | Map a survey or confirm none. Engineering with Programs |
| 5 BGC Holiday Party | Verified: 0 course enrollments; event has 13 registrations, 17 attendees | Not applicable | Verified: 0 event survey responses | Blocked: event path counts tickets (finding 5) | Decide inclusion of social events (Q2). Programs |
| 6 Security+ | Verified (14 / 13, 226 rows, 13 certificates) | Blocked | Unknown: mapping unconfirmed | Blocked | Confirm survey mapping. Engineering |
| 7 MASS Wraparound Security+ | Verified (17, 32 rows) | Blocked | Unknown: mapping unconfirmed | Blocked | Same as row 6 |
| 8 Home for the Summer | Verified (23, 115 rows, 20 certificates) | Blocked | Verified (impact 14) | Blocked | Rule sign-off. Programs |
| 9 MASS Cohort 1 | Verified (11, 53 rows, 8 certificates) | Blocked: proposed attendance-only at 80%, not approved | Verified (pre 6, post 2) | Blocked | Approve or reject attendance-only (Q4). Mica and program owners |
| 10 MASS Cohort 2 | Verified (12, 45 rows, 6 certificates) | Blocked: same proposal | Verified (pre 12, post 2) | Blocked | Same as row 9 |
| 11 Exam Prep Network+ | Verified (5, 2 rows) | Blocked | Unknown: mapping unconfirmed | Blocked | Programs |
| 12 Labs Nov 19 | Verified (42 / 41, 14 rows) | Blocked | Verified (pre 19, post 8) | Blocked | Labs rule (Devin and Linda) |
| 13 Labs Dec 8 | Verified (10, 2 rows) | Blocked | Verified (pre 3, post 0) | Blocked | Labs rule. Session may be too recent for attendance to be final |
| 14 Field Ready Lab (canceled) | Verified: 0 enrolled, 0 attendance, canceled by name | Not applicable | Not applicable: no roster | Not applicable | Proposed (not approved): show as canceled with held sessions 0, not as 0% attendance. Programs (Q1) |
| 15 Field Ready Invited Only | Verified: 0 enrolled, starts 2027-01-22 | Not applicable yet | Not applicable | Not applicable | As row 2 |
| 16 Beyond Ready | Verified: 0 enrolled, no start date | Not applicable | Not applicable | Not applicable | Confirm membership in the 20 and set a date. Programs |
| 17 Staff Cohort | Verified (4 / 3 enrolled, 64 rows from 24 learners) | Blocked | Verified (pre 4, post 0) | Blocked: staff learner rule (#1328) | Explain 24 against 4. Engineering |
| 18 Beyond the Music | Verified: 0 registrations, 0 attendees, 0 surveys | Not applicable | Verified: 0 | Not applicable | Programs: was it held with no registration tracking? Unknown |
| 19 Understanding the AI Landscape | Verified (1, 1 row) | Blocked | Unknown: no mapped survey found | Blocked | Programs. Note a hidden duplicate course with the same name exists |
| 20 Forte AI Literacy | Verified (80, 0 attendance, 235 progress rows, 16 certificates) | Blocked: needs required video weeks and checkpoint date | Unknown | Blocked: not in `MVP_CONFIRMED_SELF_PACED_OFFERINGS` | Confirm Forte as self-paced, then engineering adds the registry entry. Programs |

## Summary counts

- Offerings in scope: 20, all identified from production (membership of the exact snapshot still to be confirmed by name, see above).
- Enrollment, attendance, progress, completion and activity counts verified for all 20.
- Surveys: verified mapping and counts for 7 (rows 3, 8, 9, 10, 12, 13, 17); unknown mapping for 7 (rows 1, 4, 6, 7, 11, 19, 20); not applicable for 6 (no roster or event-only).
- Zero-roster offerings: 7 (rows 2, 5, 14, 15, 16, 18; row 5 has an event roster only). They are reported as zero enrolled, not as zero participation.
- Fully "ready" (all four metrics computable with an approved rule): 0 of 20, because no rule is approved or active.


## Repo-wide findings that apply to every row

1. **No policy is active.** `MVP_OFFERING_ACTIVE_CONFIGS` (`active-config.ts`), `MVP_SIGNAL_POLICIES` (`check-in-signals.ts`) and `MVP_CONFIRMED_SELF_PACED_OFFERINGS` (`self-paced-active-server.ts`) are all empty arrays. So for every cohort offering Active, missing-work flags, low-assessment flags and behind-progress flags are Not evaluated by design. Verified in code.
2. **Cohorts cannot be separated by identifier.** Attendance is keyed by learner, course and week, not by cohort occurrence, and `students.cohort_id` is a single current value (`HISTORICAL_COVERAGE.md`). Two cohorts that share a course slug share activity. Verified in docs and code.
3. **Attendance uncertainty blocks more than attendance.** In `queries.ts` (around lines 371 to 390), when attendance ownership is unresolved for a non-self-paced course the loop sets participation, active, completion and flags to null and `continue`s. The survey read, required-work read and signal reads sit below that `continue`, so they are skipped too. Whether that is intended is a Programs and engineering question (Q5 below). This is a code reading, not a live-data test. Verified in code, not exercised against data.
4. **Survey attribution needs an explicit course mapping.** `survey-queries.ts` only attaches a survey to a course when `appliesToTracks` lists that course slug, and keeps program-wide surveys separate. Survey response rate means "completed at least one mapped survey". Verified in code. Which mapped surveys exist per production offering is unverified.
5. **Standalone events bypass the policy registry.** Per `ACTIVE_RULES.md`, event Active currently equals attended-ticket count, independent of the empty registry, and counts tickets rather than unique learners. Whether any of the 10 known offerings use that path is unverified.
6. **Participant activity (self-paced).** The "started the content" rule is approved and implemented, but the confirmation registry is empty, so unconfirmed offerings return unknown without reading activity.


## Open questions for Programs

These are Programs decisions. The evidence is listed; none is decided here.

1. **Which offering was the canceled lab?** Production answers the identification part: `field-ready-lab` (row 14) carries a cancellation prefix in its name, has 0 enrolled and 0 attendance. Proposed (not approved): it appears in the matrix as canceled with held sessions of zero and attendance Not evaluated, so cancelation is never shown as 0% attendance. Confirm that this is the lab Fonz meant.
2. **Inclusion rules for events and talks.** Should the Holiday Party (row 5) and Beyond the Music (row 18) count in participation and active totals? Standalone events count attended tickets, not unique learners.
3. **Cohort identity.** MASS Cohort 1 and 2 have distinct slugs in production, and no offering has a `cohorts` row. Does reporting need cohort-keyed attendance anywhere else, or are distinct slugs the standing rule?
4. **Attendance-only versus required work** for cohorts and labs (rows 1, 3, 6 to 13, 17), with deadlines and time zones. Proposed (not approved): MASS cohorts attendance-only at 80%, as drafted in `ACTIVE_RULES.md`. Tracked by #1540; the approver is Programs.
5. **Should unresolved attendance suppress survey and activity results?** Evidence: finding 3. Proposed (not approved): surveys and participant activity report independently, each with its own unavailable reason.
6. **Delivery format for Forte (row 20).** Confirm it is self-paced and whether weekly deliverables are required. Production says self-paced, 12 weeks (static config said 10 units; production is the source of truth).
7. **Late joiners, extensions and excused sessions.** No explicit records exist.
8. **Dashboard membership.** Confirm the 20 rows above match the December 14 snapshot, especially row 16 (no start date) and rows 2 and 15 (2027 starts).

## Proposed follow-up issues (not created)

1. Programs confirms the 20 names against the snapshot (names only).
2. Programs sign-off sheet per program and course pair, replacing the grouped table in `ACTIVE_RULES.md`. Overlaps #1540; link, do not duplicate.
3. Decouple survey and participant activity reads from attendance ownership in `queries.ts`, with a regression test. Needs Q5 first. Relates to #1630.
4. Survey mapping inventory: add or confirm `appliesToTracks` for rows 1, 4, 6, 7, 11, 19, 20. Engineering with Programs.
5. Explain attendance learners outside the current roster (rows 6, 8, 17), for example moved or unenrolled learners.
6. Event-versus-course classification and event ids for rows 5, 18 and 19, including the attendee-versus-registration gap on the Holiday Party event.

## Method and boundaries

Repo read: issues #1656, #1655, #1540, #1630, #1490; `src/lib/mvp` rules docs and code; `survey-queries.ts`; `src/lib/surveys/platform.ts`; `catalyst.ts` survey config. Production read: SELECT only through the Supabase MCP on project `qrtvbclbrumsrwbugvrr`, in five aggregate queries (schema columns; courses with dates and hidden state; per-course counts; roster survey counts by survey type; event counts). No inserts, updates, deletes or DDL. No learner-level data was output. Issue #1656 carries a maintainer comment that it is on hold until Q1 pending Programs; this audit is documentation only. PR #1411 and issue #1630 were not touched.
