# MVP offering readiness audit (Refs #1656)

Status: draft audit, repo evidence only. Read-only. Nothing here is an approved policy, and nothing here changes dashboard behavior.

## What this is and what it is not

Issue #1656 asks for a per-offering matrix for the December 14 Impact dashboard snapshot (20 offerings, including the canceled lab). This document is that matrix, built from what the repository can prove. Three limits shape it:

- The December 14 snapshot itself is not in the repo, in the issues, or in the PR history. Only 10 offering display names appear anywhere in tracked files (the November 27 inspection in `src/lib/mvp/ACTIVE_RULES.md`, taken from earlier Overview screenshots). The other 10 rows are listed as unidentified. No names were guessed.
- No production access was used. The worktree has no `.env.local`, and the November 27 record says the only connection ever inspected was the development project. Every production fact is therefore marked unverified, with an owner and a next step.
- This file holds aggregates and configuration only. No learner records, no responses, no production writes.

Vocabulary: **Verified** means shown by code or tracked config in this repo at commit `8a90b885`. **Blocked** means it needs data or a decision I cannot reach. **Proposed** means a suggestion for Programs to accept or reject; it is not approved. A blank count is unknown, never zero.

## Repo-wide findings that apply to every row

1. **No policy is active.** `MVP_OFFERING_ACTIVE_CONFIGS` (`active-config.ts`), `MVP_SIGNAL_POLICIES` (`check-in-signals.ts`) and `MVP_CONFIRMED_SELF_PACED_OFFERINGS` (`self-paced-active-server.ts`) are all empty arrays. So for every cohort offering Active, missing-work flags, low-assessment flags and behind-progress flags are Not evaluated by design. Verified in code.
2. **Cohorts cannot be separated by identifier.** Attendance is keyed by learner, course and week, not by cohort occurrence, and `students.cohort_id` is a single current value (`HISTORICAL_COVERAGE.md`). Two cohorts that share a course slug share activity. Verified in docs and code.
3. **Attendance uncertainty blocks more than attendance.** In `queries.ts` (around lines 371 to 390), when attendance ownership is unresolved for a non-self-paced course the loop sets participation, active, completion and flags to null and `continue`s. The survey read, required-work read and signal reads sit below that `continue`, so they are skipped too. Whether that is intended is a Programs and engineering question (Q5 below). This is a code reading, not a live-data test. Verified in code, not exercised against data.
4. **Survey attribution needs an explicit course mapping.** `survey-queries.ts` only attaches a survey to a course when `appliesToTracks` lists that course slug, and keeps program-wide surveys separate. Survey response rate means "completed at least one mapped survey". Verified in code. Which mapped surveys exist per production offering is unverified.
5. **Standalone events bypass the policy registry.** Per `ACTIVE_RULES.md`, event Active currently equals attended-ticket count, independent of the empty registry, and counts tickets rather than unique learners. Whether any of the 10 known offerings use that path is unverified.
6. **Participant activity (self-paced).** The "started the content" rule is approved and implemented, but the confirmation registry is empty, so unconfirmed offerings return unknown without reading activity.

## Matrix

Columns: Program, course slug and cohort evidence; roster and schedule evidence; required work, assessments, surveys, activity sources; then each metric. Metric cells read `Verified: ...` or `Blocked: reason. Next: step. Owner: who`.

Owner names come from `ACTIVE_RULES.md` (Mica and program owners; Devin and Linda for Field Ready lab rules). Where no owner is named in the repo I wrote "Programs (owner to be named)".

### O1. Field Ready Staff Cohort

- Identifiers: program `field-ready` (unverified), course slug `field-ready-staff-cohort` (migration `20261109200000_track_staff_cohort.sql`; staff pilot starting Nov 9, 2026 per `src/lib/surveys/field-ready-staff.ts`). Cohort: single pilot, no separate cohort id verified.
- Roster and schedule: roster count unverified. Session count and dates unverified. Attendance exceptions unverified.
- Required work: unconfirmed (`null`). Assessments: pre and post survey includes three knowledge checks with no answer key in the repo. Surveys: pre and post staff survey defined in code with shared item ids (verified in code); response counts unverified. Activity source: `attendance` plus course loader.
- Flags: Blocked: no signal policy and no confirmed required-work list. Next: Programs confirms attendance-only or required work. Owner: Devin and Linda.
- Participation: Blocked: production roster and session count unverified. Next: authorized aggregate read. Owner: production data reader.
- Surveys: Partially verified: survey definitions and paired-item design exist. Blocked: eligibility of staff cohort rows under the staff and test exclusion rule is unverified. Next: aggregate response count per survey. Owner: production data reader.
- Participant activity: Blocked: depends on the staff learner rule (#1328) and an approved active rule. Next: same sign-off. Owner: Programs.

### O2. Catalyst, MASS Cohort 1 (Aug 2026)

- Identifiers: program `atg` or `catalyst` unresolved; static course slug `mass` exists in `src/lib/programs/atg.ts`, but the production slug for this cohort is unverified. Cohort 1 versus 2 versus Security+ are separate display rows but may share one slug (finding 2).
- Roster, schedule, attendance exceptions: unverified.
- Required work: proposed attendance-only at 80% with zero mandatory submissions, pending owner sign-off. Surveys and assessments: unverified. Activity source: `attendance`.
- Flags: Blocked: no signal policy. Next: confirm attendance-only. Owner: Mica and program owners.
- Participation: Blocked: slug and cohort separation unverified. Next: confirm exact program and slug pair and whether cohorts have distinct ids. Owner: Programs plus production data reader.
- Surveys: Blocked: no verified `appliesToTracks` mapping for this slug. Next: list mapped surveys. Owner: engineering with Programs.
- Participant activity: Blocked: cohort offering, so Active needs the approved rule (empty registry). Next: sign-off. Owner: Mica.

### O3. Catalyst, MASS Cohort 2 (Sept 2026)

Same as O2. Additional blocker: if Cohort 1 and Cohort 2 share one course slug, their attendance cannot be separated today. Owner: Programs to decide whether cohorts need distinct course slugs or cohort-keyed attendance (see Q3).

### O4. Catalyst, MASS Wraparound, Security+

- Identifiers: exact slug unverified. The similarly named static ATG content is not proof of this offering's identity (`ACTIVE_RULES.md`).
- All metrics: Blocked for the same reasons as O2. Next: confirm the exact program and course pair. Owner: Programs.

### O5. Catalyst, AI Fundamentals (Dec 8)

- Identifiers: unresolved whether course-backed or standalone event. Static slug `ai-fundamentals` exists in `beyond-code-centers.ts` and `ibm-ai-fundamentals` in `bgc.ts`; neither is proven to be this offering. Do not merge by title.
- Flags: Blocked. Next: classify the offering type. Owner: Programs.
- Participation: Blocked: if a standalone event, count is attended tickets, not unique learners (finding 5). Next: confirm source and event id. Owner: Programs.
- Surveys and participant activity: Blocked on the same classification.

### O6. Black Girls Code, Bay Area Holiday Party

- Identifiers: unresolved, event versus course-backed. Likely a single-day event, but the title is not evidence.
- All metrics: Blocked pending offering type. Next: verify source and event id, and decide whether a social event belongs in participation at all. Owner: Programs (inclusion rule, Q2).

### O7. Catalyst, Field Ready Lab

- Identifiers: exact production pair unverified. One of the Field Ready labs may be the canceled lab (see Q1); the repo cannot tell which.
- Required work: unconfirmed. Schedule and submission weeks unverified.
- Flags: Blocked: needs mandatory requirement list and deadlines with time zone. Owner: Devin and Linda.
- Participation, surveys, activity: Blocked on production identifiers. Next: authorized aggregate read.

### O8. Beyond Code Centers, Field Ready South Fulton

Same shape as O7. Production pair, schedule and submission weeks unverified. Owner for requirements: Devin and Linda.

### O9. Field Ready, Beyond the Music

- Identifiers: unresolved, course-backed versus standalone event. Dates, source and session count unverified.
- All metrics: Blocked pending classification. Owner: Programs.

### O10. Forte Bahamas, Foundations of AI and Digital Skills

- Identifiers: program `forte`, course `ai-literacy` (`src/lib/programs/forte.ts`, verified in tracked config). Production `track_overrides` unverified.
- Schedule: static config says self-paced, 10 units, 1 session per unit, submissions enabled. These are configured units, not held live sessions, so an 80% live-attendance denominator does not apply.
- Required work: unconfirmed. Config says each week has a short written deliverable, but submission-enabled does not prove mandatory work or deadlines.
- Flags: Blocked: no signal policy; behind-progress needs explicit required video weeks and checkpoint date. Owner: Programs (Forte owner to be named).
- Participation: Blocked: production roster unverified.
- Surveys: Blocked: no verified course survey mapping. Program-wide Forte surveys, if any, stay separate.
- Participant activity: Rule approved (one submission, reflection or marked-watched video counts). Blocked: course is not in `MVP_CONFIRMED_SELF_PACED_OFFERINGS`. Next: Programs confirms Forte as a self-paced offering, then engineering adds the registry entry. Owner: Programs, then engineering.

### O11 to O20. Unidentified

The snapshot lists 20 offerings; the repo names 10. Rows O11 to O20 cannot be filled without the snapshot. For each: program, course, cohort, flags, participation, surveys and activity are all **Blocked: offering not identified**. Next: Fonz or the snapshot owner supplies the 10 missing display names (names only, no learner data). Owner: Fonz.

## Summary counts

- Offerings in scope: 20.
- Identified from repo evidence: 10. Unidentified: 10.
- Fully verified (all four metrics have production evidence): 0.
- Partly verified (identifier or config evidence only, no production evidence): 10 (O1 to O10). O10 has the strongest repo-side evidence (slug and self-paced config).
- Blocked on every metric: 20 of 20, in the sense that no metric has production-verified evidence. Zeros were not reported for any offering.

## Metric readiness across the portfolio

| Metric | State | Why |
| --- | --- | --- |
| Flags | Not evaluated everywhere | Signal and active registries are empty by design; Programs has not approved rules |
| Participation | Unknown everywhere | Production rosters, schedules and cohort identifiers unverified; shared slugs |
| Surveys | Unknown everywhere | Needs explicit `appliesToTracks` mapping per course; code skips survey reads when attendance ownership is unresolved |
| Participant activity | Unknown everywhere | Cohorts need approved active rule; self-paced registry empty |

## Open questions for Programs

These are Programs decisions. The evidence is listed; none is decided here.

1. **Which offering was the canceled lab?** Candidates in the repo: Field Ready Lab (O7), "Dec 8 Lab" (grouped with single-day workshops in `ACTIVE_RULES.md`), or an offering outside the 10 known. Evidence: names only; no schedule or cancellation record in the repo. Proposed (not approved): the canceled lab appears in the matrix as an offering with held sessions of zero and attendance Not evaluated, so cancellation is not shown as 0% attendance.
2. **Program types and inclusion rules.** Should social events (Holiday Party, O6) and talks (Beyond the Music, O9) count in participation and active totals? Evidence: standalone events currently count attended tickets, not unique learners.
3. **Cohort identity.** Do MASS Cohort 1, Cohort 2 and Security+ (O2 to O4) get distinct course slugs, or does reporting need cohort-keyed attendance? Evidence: attendance has no cohort key and `cohort_id` is a single current value.
4. **Attendance-only versus required work** for each cohort and lab (O1 to O4, O7, O8), with deadlines and time zones. Proposed (not approved): MASS cohorts attendance-only at 80%, as already drafted in `ACTIVE_RULES.md`. This is tracked by #1540 and the approver there is Programs.
5. **Should unresolved attendance suppress survey and activity results?** Evidence: finding 3. Proposed (not approved): surveys and participant activity report independently, each with its own unavailable reason.
6. **Delivery format for Forte (O10).** Confirm it is self-paced, and whether weekly deliverables are required or optional.
7. **Late joiners, extensions and excused sessions.** No explicit records exist; check-in rules assume current roster eligibility.

## Proposed follow-up issues (not created)

1. Supply the 10 missing offering names for the December 14 snapshot, then complete O11 to O20. Owner: Fonz.
2. Authorized aggregate read for O1 to O10 and the rest: program slug, track slug, linked cohort ids, session counts, delivery-status counts, distinct submission weeks, matching event ids. No learner ids. Owner: production data reader.
3. Programs sign-off sheet per exact program and course pair, replacing the grouped table in `ACTIVE_RULES.md`. Overlaps #1540; link rather than duplicate.
4. Decouple survey and participant activity reads from attendance ownership in `queries.ts`, with a regression test. Needs Programs answer to Q5 first. Owner: engineering. Relates to #1630.
5. Cohort identity: decide and implement distinct slugs or cohort-keyed attendance. Owner: Programs decision, then engineering.
6. Event-versus-course classification for O5, O6 and O9, including an event id where applicable. Owner: Programs.
7. Survey mapping inventory per course (`appliesToTracks`), aggregate counts only. Owner: engineering with Programs. Relates to #1630.

## Method and boundaries

Read: issues #1656, #1655 (closed duplicate), #1540, #1630, #1490; `src/lib/mvp/ACTIVE_RULES.md`, `HISTORICAL_COVERAGE.md`, `LEARNING_METRICS.md`, `CHECK_IN_SIGNALS.md`, `ATTENDANCE_REVIEWS.md`; `active-config.ts`, `check-in-signals.ts`, `self-paced-active-server.ts`, `survey-queries.ts` and the attendance branch of `queries.ts`; static program configs. No database was queried. Issue #1656 carries a maintainer comment that it is on hold until Q1 pending Programs; this audit is documentation only and does not start any Programs decision. PR #1411 and issue #1630 were not touched.
