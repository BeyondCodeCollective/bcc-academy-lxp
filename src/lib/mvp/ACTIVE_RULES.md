# MVP active learner rules

Policies live in `MVP_OFFERING_ACTIVE_CONFIGS` in `active-config.ts`, keyed by exact program and course slugs. Changes use the normal reviewed-code workflow; this is not an admin settings screen.

- Cohorts: select the approved attendance threshold (default 80), grace period (default 14 days), and required weekly assignments with explicit UTC deadlines.
- Single events: select `kind: "single_event"`. Recorded attendance at a verified held required session qualifies; submissions do not apply. This adapter supports course-backed events, not separate external event systems.
- `requiredAssignments: []` explicitly confirms attendance-only eligibility. `null` means requirements are unconfirmed and status remains unavailable.
- Each assignment maps to one unique week because the current submissions source identifies work by learner, course, and week. Do not invent mappings or deadlines.

Grace is inclusive: due September 1 at 12:00 UTC means accepted through September 15 at 12:00 UTC with 14-day grace. Future assignments do not apply yet. Missing work within grace is pending (unknown), not inactive. After grace, missing or late required work fails the work criterion. Drafts do not count. Invalid/future timestamps or unavailable evidence remain unknown.

Attendance uses required sessions held so far. Missing attendance is not definitive absence; active totals stay unavailable if any learner cannot be evaluated. Filters choose overlapping offerings but do not truncate their submission or attendance evidence to the selected dates.

The live registry is intentionally empty until offering types and required assignment deadlines are confirmed. Defaults alone do not activate a policy. Submission reads use the authorized roster and course slug, not potentially stale activity program IDs. Database errors fail the load rather than producing misleading zero totals.

## Status filtering and activity scope

The status filter selects verified learner matches within each offering and recalculates participation, attendance, completion, surveys, check-in evidence, and requested demographics for those learners. Unknown memberships are excluded with a visible participation-count warning; they are not classified as inactive. An empty filtered roster means no verified matches, not necessarily no qualifying learners. All-status views retain unknown learners. Milestones overlap rather than forming exclusive labels.

Enrolled before start uses current enrollment in a future offering, not reconstructed enrollment history. Completed uses the existing verified attendance-based course completion calculation, not program graduation. Needs a check-in requires a verified flag; missing attendance alone cannot produce one.

Roster queries retain both program ID and course slug. Course membership is checked with `resolveScopeTrackSlugs` before attendance and session-delivery reads; these activity queries use course slugs rather than stale program stamps. Attendance additionally uses eligible roster IDs. Shared course slugs identify shared course activity, not independently addressable cohorts. Distinct cohorts need distinct identifiers before their activity can be separated.

## Pending owner sign-off

Mica and program owners: please confirm the following against the program briefs uploaded to the LXP. Briefs have not been verified in this change. All entries remain pending; no course is treated as attendance-only and no deadlines are inferred.

| Offering | Attendance-only? (Yes/No) | Required assignments / checkpoints | Deadline rule and time zone | Brief reference | Approver / approval date |
| --- | --- | --- | --- | --- | --- |
| Field Ready Staff Cohort (Active) | Pending | Pending | Pending | Pending | Pending |
| Catalyst — MASS Cohorts (1, 2, Security+) | Pending | Pending | Pending | Pending | Pending |
| Field Ready Lab / South Fulton | Pending | Pending | Pending | Pending | Pending |
| Single-day workshops (Holiday Party, Dec 8 Lab, Beyond the Music) | Pending | Pending | Pending | Pending | Pending |
| Forte Bahamas — Foundations of AI & Digital Skills | Pending | Pending | Pending | Pending | Pending |

Before registry entry, split each grouped row into exact program/course pairs and confirm offering type. For required work, supply each assignment/checkpoint ID, week/session mapping, and actual deadline or deadline rule with time zone. Confirm whether the existing weekly-submission records can prove each checkpoint; unsupported evidence must remain unavailable. Convert approved deadlines to explicit UTC instants and apply the approved 14-day submission grace period. The approved cohort attendance threshold is 80%.

An absent policy displays “Missing approved assignment/attendance policy mapping for this offering.” A cohort whose assignment list is still unconfirmed displays the missing requirements/deadline reason. These states remain Not evaluated, never zero or attendance-only by default. This table is a sign-off request template; it has not been sent.

## Identifier/source inspection — November 27, 2026

This is an inspection record, not policy approval. No registry entries or completion calculations were changed.

### Evidence boundary

The local `.env.local` connection points to `lmaqfzkojuvchkqjevxa.supabase.co` (identified by the user as development). Read-only metadata inspection returned five programs (`catalyst`, `atg`, `beyond-code-centers`, `forte`, `bgc`), only two `track_overrides` rows (`catalyst/network-plus`, `catalyst/salesforce-admin`), and zero `cohorts` rows. Each metadata query was below its 500-row cap. Querying `events` returned PGRST205: the table was not found in the exposed schema cache. This does not establish production table availability.

Production project `qrtvbclbrumsrwbugvrr` was not queried. Development rows cannot verify the screenshot portfolio. No learner records, submissions, or attendee details were read. Session delivery and submission-week existence for the production offerings remain unverified.

### Sign-off preparation using inspected evidence

| Display name from supplied Overview screenshots | Source / exact lookup key evidence | Attendance source and session-count evidence | Proposed rule requiring sign-off | Status |
| --- | --- | --- | --- | --- |
| Field Ready — Field Ready Staff Cohort | Migration references `field-ready-staff-cohort`; owning program slug and deployed override row unverified | Course loader uses `attendance`; actual schedule/session count unverified | Confirm attendance requirement and whether mandatory work exists; if so, exact weeks and deadlines/time zones | Pending Devin/Linda; production identifiers pending |
| Catalyst — MASS Cohort 1 (Aug. 2026) | Exact course slug and production source row unverified | Production attendance source linkage and session count unverified | Confirm attendance-only at 80%, including zero mandatory submissions | Pending |
| Catalyst — MASS Cohort 2 (Sept. 2026) | Exact course slug and production source row unverified | Production attendance source linkage and session count unverified | Confirm attendance-only at 80%, including zero mandatory submissions | Pending |
| Catalyst — MASS Wraparound — Security+ | Exact course slug and production source row unverified; similarly named static ATG content is not proof of this offering's identity | Production attendance source linkage and session count unverified | Confirm attendance-only at 80%, including zero mandatory submissions | Pending |
| Catalyst — AI Fundamentals (Dec 8) | Course-backed versus standalone event unresolved; no verified event ID | Cannot infer a single-session schedule or event source from the title | Verify source and applicable workshop/event rule | Pending |
| Black Girls Code — Bay Area Holiday Party | Course-backed versus standalone event unresolved; no verified event ID | Cannot infer event source or attendance qualification from title | Verify source and applicable workshop/event rule | Pending |
| Catalyst — Field Ready Lab | Exact production pair/source row unverified | Production schedule and submission weeks unverified | Confirm mandatory requirements, if any, and deadlines/time zones | Pending Devin/Linda |
| Beyond Code Centers — Field Ready South Fulton | Exact production pair/source row unverified | Production schedule and submission weeks unverified | Confirm mandatory requirements, if any, and deadlines/time zones | Pending Devin/Linda |
| Field Ready — Beyond the Music | Course-backed versus standalone event unresolved; exact key unverified | Production dates, source, and session count unverified | Verify source, schedule, and applicable rule | Pending |
| Forte Bahamas — Foundations of AI & Digital Skills | Repository static configuration: `forte` + `ai-literacy` in `src/lib/programs/forte.ts`; production overrides unverified | Static configuration: self-paced, 10 units, 1 session per unit, submissions enabled. These are configured units, not proof of 10 held live sessions | Confirm a suitable self-paced active policy and required work; do not assume an 80% live-attendance denominator | Pending |

### Verified implementation paths

- Registry: `active-config.ts`, exact `programSlug` + `courseSlug`. It remains empty. Cohorts specify attendance threshold, submission grace, and an explicit assignment list; `null` means unknown, `[]` means approved no required work. Course-backed `single_event` entries also use this exact pair. There is no `eventId` variant in this registry.
- Course configuration: `programs/server.ts` merges static definitions with `track_overrides`, resolving the owning program. An override alone is not necessarily the entire schedule. `cohort-queries.ts` links cohort metadata by exact program ID and track slug; cohort metadata is not a historical roster.
- Course attendance: `queries.ts` loads `attendance` by program ID, track, and eligible learner IDs. The evidence includes week number, session number, and check-in timestamp. `course-performance.ts` reads completed delivery slots from `session_content` status/status_2/status_3; dates and multi-session structure come from resolved course configuration. Production contents were not verified here.
- Required submissions: `submission-queries.ts` selects `id, student_id, track_slug, week_number, submitted_at`. `required-work.ts` matches learner + course + week; configuration assignment IDs label requirements but are not a verified database assignment join. Submission-enabled settings do not prove mandatory work or deadlines.
- Standalone events: `event-queries.ts` reads `events` by program, then `event_registrations` by event/program and `event_attendees` by event. Attendee fields include ID, registration ID, status, and checked_in_at. `event-summary.ts` requires a confirmed registration and attended ticket status with a valid check-in timestamp no later than evaluation time. Counts represent tickets, not unique LXP learners.
- Important existing behavior: standalone event `active` currently equals supported attended-ticket count, independent of the empty course policy registry. Standalone events do not currently wait for an entry in that registry. Whether a named screenshot offering uses this path must be verified. No change to that behavior was made during inspection.
- “Needs check-in” is evidence-driven. A generic attendance percentage below 80% is not by itself approval to flag a learner; use the separately configured check-in rules and required evidence. Completion remains separate.

### Production metadata still needed for sign-off

Ask an authorized production reader for offering metadata only: program slug, track slug and display name, owning program, linked cohort IDs, resolved schedule units/dates/session counts, delivery-status counts, distinct submission week numbers (no learner IDs or content), and any matching event IDs with source confirmation. Include a program-brief reference and owner approval for each exact offering. Do not merge course and event records by title. Split grouped cohorts into individual approved rows before populating the registry.

## Self-paced active: started content

The isolated self-paced evaluator implements the approved “started the content”
rule. One submitted assignment, submitted reflection, or video marked-watched
acknowledgment at or before evaluation time qualifies. A marked-watched action
is self-reported evidence, not proof of playback. Logins, enrollment, attendance,
resource opens and draft saves do not qualify.

Evidence must match the exact program, course and learner. Valid positive
activity establishes active even when other evidence is incomplete. Without
positive evidence, false requires complete valid reads; incomplete, malformed,
timezone-free or future evidence remains unknown. Duplicate learners and actions
do not inflate the count. Aggregates stay unavailable if any learner is unknown.

The server adapter reuses the existing authorized learner-activity reader.
Callers must authorize the offering and eligible roster before invoking it.
MVP_CONFIRMED_SELF_PACED_OFFERINGS remains empty: unconfirmed offerings return
unknown without reading activity. This change adds no dashboard call sites,
course activations, migrations, UI, or certificate/completion rule changes.
Integration and batching across offerings belong to PR B.


### Dashboard integration and delivery review

The dashboard resolves authorized, filtered rosters before loading confirmed
self-paced offerings together through the batched learner-activity loader.
The confirmation registry remains empty. Unconfirmed offerings perform no
self-paced activity reads and retain unknown Active results.

Active coverage deduplicates learners across fully evaluated offerings. The
Impact card labels partial coverage; the complete summary and export remain
unavailable if any selected offering is unevaluated. Status filters use the
same evaluation before recalculating the filtered roster.

Recordings on required sessions whose offering end date has passed in Eastern
Time prompt delivery review in the existing staff review panel. Recording URLs
stay on the server. A recording never verifies delivery or changes completion;
an authorized instructor/admin must confirm delivery in the course curriculum.
No attendance-review page, instructor links, or new migrations are introduced.
