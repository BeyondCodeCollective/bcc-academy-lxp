# Admin UX audit (LXP #1468)

Goal #1457, Logged-in UX cleanup. This is an audit only: no product code changed. The question Fonz asked was whether the admin works, whether it makes sense, and whether the Manage menu is too clunky. Short answer: most pages work, but the menu carries 16 items for a master, several lead to empty or redirect-only features, and the same job (analytics, course lists, signups) is spread across two to five places.

## How this was done

I signed in as `is_test` accounts through `supabase.auth.admin.generateLink` (no email sent) and ran the dev server with `SUPER_ADMIN_EMAILS` set to pass the invite gate. I drove a headless browser through every route under `src/app/dashboard/admin/` (47 `page.tsx` files, including the ones nothing links to), as master, super_admin and admin, clicking tabs, menus, filters and dialog openers. The crawler aborted every non-GET request, so nothing was saved, sent, hidden, enrolled or deleted. Where a button's effect mattered, I judged it from its handler in code.

The instructor role has no test account, so instructor findings are marked **read from code**. Usage evidence is read-only: page views from `activity_events` (captured since 2026-06-29, paths without query strings), PII reads and exports from `admin_access_log`, and row counts of the tables behind each feature. `.env.local` points at prod, so nothing but SELECTs ran. Screenshots are in `docs/ux/admin-audit/` at 1440 wide, and 390 wide for the pages staff use on phones. Rows that list people are blurred or cropped. Raw crawl captures stayed outside the repo because the blur on them was incomplete.

## Summary

The admin shell (Courses, People, Analytics, MVP Dashboard tabs plus the Manage dropdown) is coherent and fast enough. The weight is in Manage. A master sees 16 links in three groups. A third of them point at features with no data (Resources has 0 rows, AI tutor handoffs has 0 rows across all three tables behind it, Announcements has 2), or at pages that exist twice (Registrations beside Signups, Participant locations beside Analytics). The menu also changes shape depending on which page renders it, so the same person sees different items in different places. Analytics lives in five places, and the MVP Dashboard is the slowest page in the admin (24 s) and has its own visual language.

## Proposed Manage menu

From 16 items to 9 for a master, 7 for a super_admin, 5 for an admin. Taste calls are flagged in the findings.

| Group | Item | Who | Notes |
|---|---|---|---|
| Content | Courses | admin+ | Replaces "Manage courses". Home Courses tab becomes the single list; this opens the builder. |
| Content | Landing pages | admin+ | Keep, after test pages are cleaned out. |
| Content | Photo library | super_admin+ | Keep for now; long term fold into the course and landing editors (F11). |
| People | Applications | admin+ | Keep. |
| People | Signups | admin+ | Registrations (Eventbrite orders) merged in as a filter. |
| People | Events | admin+ | Keep. Agreements becomes a tab inside Events. |
| Platform | Program access and organizations | master | One page, two tabs. |
| Platform | Insights | master, super_admin | One home for Platform analytics, MVP Dashboard and Platform health as tabs. |
| Platform | Settings | super_admin+ | Reduced to real settings. The survey and form link hub moves to the Surveys tab of Analytics. |

Removed from the menu: Announcements (move to the course page where the 2 existing rows live, F6), Resources (hide until a course uses it, F6), Participant locations (becomes a block in Analytics, F8), Participation agreements (tab under Events), AI tutor handoffs (0 rows, F5), Registrations (never in the menu, folded into Signups). Nothing is deleted. Every page keeps its URL and redirects, so bookmarks survive.

## Inventory

Columns: reach = how you get there. Works = loaded with no error and no empty-state dead end. Effort S/M/L. Taste = needs Fonz's call.

| Page | Manage label | Roles | Works | Used (evidence) | Verdict | Effort | Taste |
|---|---|---|---|---|---|---|---|
| `/` home (Courses, People, Analytics tabs) | none (tabs) | instructor+ (instructor sees assigned tracks only, read from code) | yes | main landing, highest views | keep | S | no |
| `/` Analytics > Attendance, Surveys, Engagement, Progress | none | admin+ | yes (Engagement shows PII, see F10) | Engagement 76 active learners shown on test run; core | keep, absorb exit-surveys and insights | M | no |
| `/programs` | Manage courses | admin+ | yes | 322 views | merge into home Courses (F7) | M | yes |
| `/programs/new`, `/programs/[slug]/edit` | none | admin+ | yes | builder, in use | keep | S | no |
| `/landing`, `/landing/new`, `/landing/[slug]` | Landing pages | admin+ | yes | 38 pages in DB, 6 look like tests | keep, clean data | S | no |
| `/announcements` | Announcements | admin+, instructor | yes | 2 rows total | merge into course page | M | yes |
| `/media` | Photo library | super_admin+ | yes, slow (10 s) | used when building landing pages | keep, speed up, later fold in | M | no |
| `/resources` | Resources | admin+, instructor | yes, empty | 0 rows | hide until used | S | yes |
| `/applications`, `/applications/new`, `/applications/[slug]`, `/applications/[slug]/edit` | Applications | admin+ | yes | in use | keep | S | no |
| `/landing-signups` | Signups | admin+ | yes | in use | keep | S | no |
| `/registrations` | none | master | yes | 6 Eventbrite orders, last 07-16 | merge into Signups | S | no |
| `/events`, `/events/new`, `/events/[id]` and `check-in`, `qr`, `edit`, `survey`, `import`, `/events/learner/[studentId]` | Events | admin+ | yes | in use; check-in and qr are phone pages | keep; test event still listed (F9) | S | no |
| `/locations` | Participant locations | admin+ (program-flagged) | yes | exports logged | fold into Analytics | M | no |
| `/agreements` | Participation agreements | admin+ | yes | low | merge into Events | S | yes |
| `/instructor` | AI tutor handoffs | instructor+, master (checked in code, line 36) | yes, empty | 0 rows in `deployment_notes`, `human_checkpoints`, `instructor_flags` | hide | S | yes |
| `/access` | Program access | master | yes | low, master only | merge with Organizations | S | no |
| `/organizations` | Organizations | master | yes | low | merge with Program access | S | no |
| `/features` | Settings | super_admin+ | yes | low | keep, trim (F12) | M | yes |
| `/platform-analytics` | Platform analytics | master | yes | master only | keep under Insights | S | no |
| `/health` | Platform health | master | one "fetch failed" on the local run, see F13 | master only; nightly brief covers it | keep under Insights | S | no |
| `/mvp` and sub-routes | MVP Dashboard tab | admin+ (BGC admin bounced) | yes, 24 s load | 75 views; `mvp/learners/directory` 1,715 PII reads | keep, speed up, restyle (F4) | L | no |
| `/exit-surveys` | none | admin+ | 404 without `?course=` | reachable from course insights only | fix or merge into Surveys tab (F3) | S | no |
| `/exams`, `/exams/[studentId]` | none | master | yes | 19 views in 90 days, reached from course insights only | keep, add a menu or Analytics link | S | yes |
| `/assessments`, `/assessments/[studentId]` | none | admin+ | yes | 2 rows | hide | S | yes |
| `/staff` | none | master | yes | 0 views | hide | S | yes |
| `/attendance-reviews` | none | instructor+ (gate inside loader via `facilitate_cohort`) | yes, unstyled | 0 views | restyle or remove (F14) | S | yes |
| `/surveys`, `/surveys/all`, `/surveys/[surveyId]` | none | admin+ | redirect | `/surveys` goes to `/insights` | remove the two redirect hops (F3) | S | no |
| `/insights` | none | admin+ | redirect to `/?tab=insights` | none | remove | S | no |
| `/invites` | none | admin+ | redirect to `/?tab=students` | none | remove | S | no |
| `/allowlist` | none | admin+ | redirect to `/invites`, then home | none | remove | S | no |
| `outcomes/` | none | none | no page, only `outcomes-dashboard.tsx` | dead component | remove after checking imports | S | no |

## Per-role matrix

Observed for master, super_admin and admin. Instructor is read from code.

| Area | Master | Super admin | Admin | Instructor (read from code) |
|---|---|---|---|---|
| Home, courses, People, Analytics | yes | yes | yes | assigned tracks only |
| Manage courses, Landing, Applications, Signups, Events | yes | yes | yes | no |
| Announcements, Resources | yes | yes | yes | yes (`canAccessAdminPanel`) |
| Photo library, Settings | yes | yes (lost on `/landing`, see F1) | no | no |
| Organizations, Platform analytics, Health | yes | bounced | bounced | no |
| Program access | yes | bounced | bounced | no |
| MVP Dashboard | yes | yes | yes (BGC admin bounced) | no |
| AI tutor handoffs, Attendance reviews | yes | yes | yes | yes (`facilitate_cohort`) |
| Exams, Staff, Registrations | yes | bounced | bounced | no |

A BGC admin is bounced from media, access, features, organizations, platform-analytics, health, exams, registrations, staff and mvp. The bounce is silent: you land on the home with no message (F2).

## Findings, ranked

**F1. The Manage menu changes depending on the page you are on.** Evidence: `home-tab.tsx` renders `<ManageMenu isMaster isSuper programSlug>`, but `landing/page.tsx`, `landing/new/page.tsx`, `landing/[slug]/page.tsx` and `organizations/page.tsx` pass fewer props. A super_admin loses Photo library and Settings on `/landing`. A master loses Participant locations on non-home pages. Screenshots: `manage-menu-master-1440.png`, `landing-1440.png`. Fix: render the menu once in `admin/layout.tsx` and derive props from the session. Effort S. Taste call: no.

**F2. Gated pages bounce silently and the menu offers pages the role cannot open.** Evidence: the filter in `manage-menu.tsx` checks `master`, `superOnly` and `programs` but not capability, so an admin sees "AI tutor handoffs" which is empty, and a role that fails a page gate gets redirected to the home with no explanation. Fix: filter by the same capability check the page uses, and show a short "you do not have access" notice on redirect. Effort S. Taste call: no.

**F3. Five routes only redirect, and one 404s.** Evidence: `/surveys` to `/insights` to `/?tab=insights`, `/invites` to `/?tab=students`, `/allowlist` to `/invites` to the home, and `/exit-surveys` returns 404 without a `?course=` query. Fix: point links at the final target, delete the redirect pages once usage is zero, give `/exit-surveys` a course picker or fold it into the Surveys sub-tab. Effort S. Taste call: no.

**F4. Analytics lives in five places.** Evidence: the Analytics tab (four sub-tabs), Platform analytics (master), MVP Dashboard (own shell, 75 views, 24 s load), `/insights`, `/exit-surveys`. Each answers a slightly different question with different cards and filters. Screenshots: `analytics-*-1440.png`, `platform-analytics-1440.png`, `mvp-1440.png`. Fix: one Insights home with tabs for Course, Platform and Performance, and speed up the MVP loader. Effort L. Taste call: yes, since it changes how Fonz reads numbers.

**F5. Features nobody uses are in the menu.** Evidence: AI tutor handoffs has 0 rows in all three backing tables, Resources has 0 rows, Announcements has 2, Assessments 2, Staff 0 views. Fix: hide the entry until the table has rows, keep the route. Effort S. Taste call: yes, because Fonz may plan to use Resources and handoffs soon.

**F6. Announcements and Resources are course content filed as platform content.** Evidence: both are scoped to a course or program, but sit under Content next to builders for whole programs. Fix: move them to a course page tab. Effort M. Taste call: yes.

**F7. Courses are listed twice.** Evidence: the home Courses tab and `/programs` (322 views) show the same courses with different actions. Fix: make the home list the one list and send "Manage courses" to it. Effort M. Taste call: yes.

**F8. Registrations and Participant locations duplicate other pages.** Evidence: 6 Eventbrite orders in `/registrations` (last 07-16) sit apart from `/landing-signups`; locations is a stat that belongs with Analytics. Fix: merge Registrations into Signups as a source filter, move locations into Analytics. Effort S for Registrations, M for locations. Taste call: no.

**F9. Test data is visible in production admin.** Evidence: 38 landing pages including `test`, `test-test`, `lacreelin-test`, `linkedin-optimization-test`, `bgc-zztest`, a typo slug `catlayst-labs`, and one whose slug is a full URL; "ZZ test event (delete me)" still shows in Events. Fix: Fonz decides which to hide (hide, never delete, per the standing rule), and a slug validator rejects URLs. Effort S. Taste call: yes, hiding is Fonz's decision.

**F10. Analytics > Engagement shows names and emails with no friction.** Evidence: the per-learner table lists name, email and course for 190 learners and has an Export CSV button. Exports are logged in `admin_access_log`, but the page itself loads the full list on open. Fix: collapse the table behind a "Show learners" control and log the view. Effort S. Taste call: yes.

**F11. Photo library is slow and detached from where photos are used.** Evidence: `/media` took about 10 s to load. Fix: paginate and thumbnail, then offer the picker inline in the course and landing editors. Effort M. Taste call: no.

**F12. Settings is a link hub with hardcoded origins.** Evidence: `/features` mostly lists survey and form URLs built from a fixed origin, so links are wrong on previews and local. Screenshot: `settings-1440.png`. Fix: build links from the request host, move survey links to Analytics > Surveys, keep real toggles only. Effort M. Taste call: yes.

**F13. Platform health showed "Checks failed to run: TypeError: fetch failed" once.** Evidence: `health-1440.png`. It happened on a local run, so it may be a missing key or network on the dev machine rather than a prod bug. Not verified in prod. Fix: show which check failed instead of one string, and test it against the preview. Effort S. Taste call: no.

**F14. Attendance reviews is an unstyled raw form.** Evidence: `attendance-reviews-1440.png` and `-390.png`, 0 views, gate inside the loader (`attendance-review-options.ts`). Fix: restyle with the page header and table primitives or drop it. Effort S. Taste call: yes.

**F15. Page chrome is inconsistent.** Evidence: widths, breadcrumbs and header patterns vary across pages, and the MVP shell uses yellow and blue buttons and "Partial total" cards that do not match the rest. Fix: compose every admin page from `PageHeader` and `Section` (DESIGN.md). Effort L. Taste call: no.

**F16. An unknown or hidden `?tab=<slug>` falls back to the home without a message.** Evidence: crawl of `/?tab=insights` and an invalid slug. Fix: show a "course not found or hidden" notice. Effort S. Taste call: no.

**F17. Noise in the console on every admin page.** Evidence: a hydration mismatch from the CSP nonce on the theme-init script, and Google Analytics `connect-src` blocks (also reported to the CSP sink). The dev overlay can make the first worse, so confirm in a production build. Fix: pass the nonce to the theme script consistently and add the GA host to `connect-src` or drop GA. Effort S. Taste call: no.

**F18. Orphan code.** Evidence: `outcomes/` has `outcomes-dashboard.tsx` and no page. Exams, Assessments and Staff are not in any menu. Fix: delete the component if unused, link Exams from Analytics. Effort S. Taste call: no.

## Not covered

The instructor role was never logged in, so its views are read from code only. Dialogs that save or send (Add people, Bulk assign, publish, import, run fix) were not opened beyond their trigger and were judged from handlers. Page views start 2026-06-29, so features used before that show low counts. The dev overlay and hydration noise may differ in production. Platform health was checked once on a local build.
