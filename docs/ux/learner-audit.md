# Learner UX audit (LXP #1458, goal #1457)

Audit only. No product code changed. Date: 2026-12-05.

## How this was done

Pages marked **live** were opened locally against the prod database with a minted session (`auth.admin.generateLink`, no email sent) at 390 and 1440 wide. Pages marked **code** were read from `src/app/dashboard/` but not seen, because no test account reaches them.

Only three `is_test` students exist and none is a plain student: two are super admins and one is an admin. So the course views below use "preview as student" on a super admin test account, with the preview cookie pointing at one course per skin (`catalyst-labs-nov19`, `ai-literacy` for Forte, `ai-fundamentals-fellowship` for BGC). The preview cookie sends a previewing user to the course page even with several courses, so the multi-course grid is partly code-only. The BGC home did render a multi-course home live, but that is the staff view of it.

No forms, surveys, uploads or Zoom joins were touched. One side effect to know about: every page view fires `POST /api/events`, so the test account got a few `activity_events` rows in prod.

Screenshots are in `docs/ux/learner-audit/` (`<scenario>-<page>-<390|1440>.png`). The test learner's first name was replaced in the DOM before capture. Staff-only admin screens were not kept, because they show real rosters. Screens that were identical across skins were dropped to keep the PR small.

## Flow map

### Getting in

| Step | URL | How you reach it | What it is for | Seen |
|---|---|---|---|---|
| Sign-in | `/login` | Header link, invite email, any logged-out `/dashboard` hit | Email field, sends a link and a typed code. After send, a code field appears. "No account found" lists joinable programs with `/join/<slug>` buttons | live (`public-login`) |
| Interstitial | `/auth/confirm?token_hash=...` | Link in the sign-in email | Holds the one-time token so Outlook Safe Links cannot burn it. Auto-submits with JS, button without | live (`confirm-interstitial`, JS off) |
| Callback | `/auth/callback` | Form submit from the interstitial | Verifies the token, repoints program cookies, picks the landing page | code |
| Invite | `/invite/<token>`, `/join/<slug>` | Admin-minted link, program join page | Account creation and enrollment | code |
| Login landing | `/dashboard`, `/dashboard/track/<slug>` or `/dashboard/admin` | After callback | Staff land on admin, single-course learners on their course (seen with the test account) | live for staff, code for students |

### Learner dashboard

| Page | URL | How you reach it | What it is for | Seen |
|---|---|---|---|---|
| Home | `/dashboard` | Sidebar Home, logo | Single course: redirects to the course page (page.tsx:586). Several courses: Happening next panel, to-do rows, one card per course. Several hops can fire first (see F4) | live (BGC multi-course), code (rest) |
| Course page | `/dashboard/track/<slug>` | Home redirect, card, nav | Live cohort: week grid and "Open Week N". Self-paced: week list and calendar. Single-event course: pre-session checklist, then jumps to week 1. Certificate and "One last check-in" banners sit at the top | live |
| Week page | `/dashboard/track/<slug>/<n>` | Course page CTA, sidebar week list | Join info, watch and read, reflection and submission, survey, prev and next. A gated or single-event week bounces back to the course page | live (Forte), bounces (Catalyst) |
| Live room | `/dashboard/track/<slug>/<n>/live` | "Join session" on the week page | Zoom embed, only on the session day | code, not opened |
| Week exit | `/dashboard/track/<slug>/<n>/exit` | After a session | Exit survey | code |
| Surveys | `/dashboard/survey/<id>` | Home to-do row, forced redirect from layout when a required survey is open | Signed-in survey. Public `/survey/<id>` forwards enrolled learners here | code |
| Pathway profile | `/dashboard/assessment`, `/results`, `/exit` | Home to-do row when enabled | Confidence check in and out. Redirects home when the program has it off | code |
| Agreement | `/dashboard/agreement` | Gate on certain tracks | Sign before first access, redirects to the course once signed | code |
| Practice exam | `/dashboard/exam/<id>` | Link from course content | Timed exam, enrollment gated | code |
| Certificate | `/certificate/<id>` | Course page banner (new tab) | Public, shareable page | code |
| Help | `/dashboard/help` | Sidebar Help | Program handbook: program facts, rhythm, instructors, sessions, expectations | live |
| Settings | `/dashboard/settings` | Avatar menu | Two email toggles and the calendar subscription link | live |
| Resources | `/dashboard/resources` | Sidebar, when the program has any | Links and materials | live (empty on Catalyst) |
| AI Tutor | `/dashboard/tutor` | Sidebar, only when `tutorConfig.enabled` | Chat | live (Forte), 404 elsewhere |
| Workshops | `/dashboard/workshops` | Sidebar, BGC staff only | Past workshop recordings | live (BGC), 404 elsewhere |
| Lunch and Learn | `/dashboard/lunch-learn`, `/<id>` | L&L cohort learners | Recording grid | code |
| Switch program | `/dashboard/switch-program?track=` | Auto redirect when the cookie is stale | Repoints cookies, lands on the course. Prefetch gets 204 | code |
| Staff welcome | `/dashboard/staff-welcome` | Staff emails only | Welcome page | code |

### Unlinked or legacy routes (no UI links to them)

`/dashboard/start` redirects to `/dashboard/help#welcome`. `/dashboard/guide` redirects to `/dashboard/help#instructor-guide` (staff) or home. `/dashboard/courses` redirects to `/dashboard/admin`. `/dashboard/mass/<week>` and `/dashboard/techplus/<week>` redirect to `/dashboard/track/<slug>/<week>`. `/dashboard/insights` is staff-only and bounces learners home. `/pathways/<slug>`, `/quiz`, `/assessment-preview` are public marketing and intake pages.

### Observed redirect chains (mobile and desktop identical)

- `/dashboard/courses` -> `/dashboard/admin` -> `/dashboard` -> course page (3 hops) for a previewing learner.
- `/dashboard/insights` -> `/dashboard` -> course page (2 hops).
- `/dashboard/assessment` -> `/dashboard` -> course page when the assessment is off.
- `/dashboard/track/<slug>/1` -> course page on a single-event course.

### Per learner type

| Learner | Landing | Notes | Seen |
|---|---|---|---|
| Single course, live cohort (Catalyst) | Course page directly, no home | Pre-session checklist first: Learner Intake Form, Pre-Program Survey | live |
| Single course, self-paced (Forte) | Course page, then week page | Calendar plus week list | live |
| Multi-course (BGC) | Home with Happening next, a featured course and an "Also enrolled in" grid | Staff view of it | live, plus code |
| Multi-course across programs | Home with a cross-program list, or switch-program redirect when only one course is in another program | | code |
| Forte, BGC skins | Per-program color and logo on the same chassis | Forte teal, BGC purple, Catalyst cobalt | live |

## Findings, ranked

### Status on main (checked 2026-12-05)

The audit ran on a checkout that was behind main. Re-checked against main afterwards: 10 of 11 findings are already fixed, and only F6 is open.

| Finding | Status | Fixed by |
|---|---|---|
| F1 Help page wrong program facts | Fixed | #1465 |
| F2 Self-paced empty calendar and count mismatch | Fixed | #1463 |
| F3 Same event said three times on BGC home | Fixed | #1469 |
| F4 Dead or bouncing routes | Fixed. `/dashboard/start` stays because `platform-map` links to it | #1464, #1475 |
| F5 Resources nav opens an empty page | Fixed | #1464 |
| F6 Black sign-in does not match the product | Open, taste call | none |
| F7 Tutor names the wrong program | Fixed (the header no longer names a program) | #1463 |
| F8 Help section explains the sidebar | Fixed (section is gone from `help/page.tsx`) | not traced |
| F9 Disabled features show Page not found | Fixed | #1464 |
| F10 Exit steps in four places | Fixed (one Wrap up card) | #1470 |
| F11 Staff overlays cover the footer | Fixed | #1463 |

The finding text below is the original audit, kept as written, so it describes the state before those PRs.

Effort is S (under a day), M (a few days), L (a week or more).

**F1. Help page shows the wrong program facts.** On Catalyst, "Your program" says start date Tuesday, March 24, 2026 and length 10 weeks, for a one-week course that starts November 19. The values come from the program, not the learner's course (`help/page.tsx:143`). A wrong date on the page meant to unstick learners is worse than none. Evidence: `catalyst-live-help-390.png`, `-1440.png`. Fix: show the enrolled course's dates, or delete the block. Effort S. Not a taste call.

**F2. Self-paced course page leads with an empty calendar on the wrong month.** The Forte course opens on June 2026 (today is December), with almost no events, a Calendar/List toggle, and "Show 12 earlier sessions". The header says 10 weeks while the list says 12 sessions. A self-paced learner has no schedule to read. Evidence: `forte-selfpaced-home-1440.png`, `-390.png`. Fix: hide the calendar for self-paced courses and show the week list only. Reconcile the week count. Effort S. Partly a taste call.

**F3. BGC multi-course home says the same event three times.** The hero strip says "Next up is Black Girls Code Bay Area Holiday Party", the "Up next" card directly below repeats it, and the course appears again under "Also enrolled in". Three blocks, one fact. Evidence: `bgc-home-1440.png`, `-390.png`. Fix: drop the hero strip sentence or the Up next card, and keep one. Effort M. Taste call.

**F4. Dead or bouncing routes.** `/dashboard/start`, `/guide`, `/courses`, `/insights`, `/mass/<week>` and `/techplus/<week>` exist only to redirect, and `/courses` takes three hops to land. Nothing in the UI links to them, though old emails might. Evidence: redirect chains above. Fix: check the logs and email templates for inbound hits, then delete the unlinked ones and collapse the rest to one hop. Effort S. Not a taste call.

**F5. Resources in the nav opens an empty page.** On Catalyst the sidebar shows Resources, and the page says "No resources yet, check back soon." `programHasResources` passes at program level while the page filters further. Evidence: `catalyst-live-resources-390.png`. Fix: use the same filter for the nav item and the page. Effort S. Not a taste call.

**F6. Black neon sign-in does not match the rest of the product.** Login and the interstitial are black with electric green. The dashboard is light and carries the program skin. A Forte or BGC learner sees BCC branding at the first step and a different brand one click later. Evidence: `public-login-390.png`, `confirm-interstitial-390.png`. Fix: skin login and the interstitial from the invite's program. Effort M. Taste call.

**F7. Tutor says "Catalyst" inside the Upskill Bahamas skin.** The chat header reads "Your Catalyst study companion" while the shell is Forte teal. The component uses `program.name` (`ai-tutor-chat.tsx:105`). This might be a preview artifact of how the program resolves under the cookie, so confirm with a real Forte learner before fixing. Evidence: `forte-selfpaced-tutor-390.png`. Fix: resolve the program from the course. Effort S. Not a taste call.

**F8. Help page spends a section explaining a two-item sidebar.** "Using the platform" describes Home and Help, which the learner is already looking at. The page is long (about 2,100 px on a phone) for a one-week course. Evidence: `catalyst-live-help-390.png`. Fix: remove the section and shorten the page to contacts and sessions. Effort S. Taste call.

**F9. Disabled features answer "Page not found".** `/dashboard/tutor` and `/dashboard/workshops` render the 404 page outside their programs. A bookmarked or emailed link ends in a dead end instead of home. Evidence: `catalyst-live-tutor-390.png`. Fix: redirect to `/dashboard`. Effort S. Not a taste call.

**F10. Exit steps are spread over four places (code only).** A week exit survey, a "One last check-in" banner from the assessment, the certificate banner, and any survey the layout forces. A finishing learner may meet several in a row with no sign of how many remain. Not seen live. Fix: walk one finishing learner through it before changing anything, then merge into one "wrap up" step. Effort M. Taste call.

**F11. Staff overlays cover the footer on a phone.** The preview pill, tutor bubble and top bar stack over the bottom of the page at 390 wide. Staff only, so low priority. Evidence: `forte-selfpaced-home-390.png`. Fix: lift the pill above the footer. Effort S.

### Checked and fine

No horizontal overflow at 390 on any page captured. The `/auth/confirm` interstitial does its job and the button fallback is clear. Settings is two toggles plus the calendar link, which is the right size. Single-course learners skip the empty home, as designed.

## Gaps and test accounts that would close them

Test accounts would let a future pass see what this one read from code:

1. A plain `student` enrolled in two Catalyst courses, for the multi-course grid without staff chrome and the real landing and redirect hops.
2. A plain student in Forte on `ai-literacy`, to confirm F2 and F7 without preview.
3. A plain student in BGC, for the BGC home and checking that Workshops stays hidden.
4. A student with a pending required survey and an open exit check-in, for F10.
5. A student with a finished course and certificate (the `/certificate/<id>` page shows a real name, so it needs a test one).
6. A student on a session day, for the live room and Join session states.

Creating these writes to prod, so that decision is Fonz's.
