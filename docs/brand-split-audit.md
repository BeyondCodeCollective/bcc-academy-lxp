# Brand split audit (BCC vs BGC)

Issue: #1436. Scope: surfaces that can show one brand's content to the other once learn.wearebcc.org and learn.wearebgc.org are separate front doors on one app. Method: a read of the routing layer and a grep of every public or learner-facing consumer of programs, events, landing pages and emails. "Verify" marks items I read only at the call site, not end to end.

## Root cause

`DOMAIN_MAP` (`src/lib/programs/index.ts`) sends `learn.wearebcc.org` to `MARKETING_SLUG`, the apex context. The apex has no `programs` row, so every consumer that special-cases it (`program.slug === MARKETING_SLUG`, `getJoinablePrograms()`, `getEveryProgramConfig()`) shows all programs, BGC included. `learn.wearebgc.org` maps to `bgc` alone, so BGC does not see BCC content today; the leak runs from BGC's content into the BCC host, and from the BCC host's shared lists into BGC logins.

Good news: `programs.org` (`bcc` | `bgc`, NOT NULL, migration 20261205010000) already tags every program including admin-created ones, and `listProgramsForOrg()` reads it. The brand scope should be that column, not a hardcoded slug list. Note: confirm the migration is applied to prod before relying on it (I did not touch prod).

## Brand scope helper (added in this PR)

`src/lib/programs/brand.ts`:

- `brandForHost(host)` and `brandForHeaders(h)`: learn.wearebcc.org gives `bcc`, learn.wearebgc.org gives `bgc`, anything else (apex, previews, localhost) gives `null` (unscoped, behavior unchanged).
- `programIdsForBrand(svc, brand)`: ids of programs where `org = brand`. Empty on failure so callers fail closed.
- `programInBrand(programOrg, brand)`: single-row check.

Defaults match the brief: BCC brand shows every `org = 'bcc'` program (Catalyst, ATG, Beyond Code Centers, Forte, Field Ready, dynamic orgs unless retagged); BGC brand shows `org = 'bgc'`. Staff and the super-admin program switcher are untouched: the switcher sets `program-override`, which only applies off production hosts. On a brand host the brand scope applies regardless of the override (to decide: whether staff should be able to cross brands on a brand host; today they cannot on events).

Plug points, in order of value: (1) one `getBrandProgramSlugs()` server helper cached per request, (2) `getJoinablePrograms()` callers take an optional brand filter, (3) a `programId IN (...)` scope in every public query, (4) an enrollment guard on `/join`, `/apply` and landing pages.

## Surfaces

Risk: **leak** = real content or people from the other brand visible; **cosmetic** = wrong branding or copy only.

| # | Surface | File | Current behavior | Risk | Proposed fix |
|---|---|---|---|---|---|
| 1 | Events directory `/events` | `src/app/events/page.tsx` | Apex context queried every program's events | leak | **Fixed in this PR** (brand scope on host) |
| 2 | Public events feed | `src/app/api/public/events/route.ts` | Any `?program=` served from any host | leak | **Fixed in this PR** (brand host 404s the other brand's program) |
| 3 | Event detail + register | `src/app/events/[slug]/page.tsx`, `register/page.tsx`, `src/lib/events-server.ts` `getEventBySlug` | Slug lookup prefers current program, then falls back to any program's event | leak (direct URL) | **Fixed**: Event detail and register scope to the host brand's programs (`inScope` in `events-server.ts`); other brand 404s |
| 4 | Event landing lookup | `src/lib/events-server.ts` `getEventForLanding` | "page's program first, then any" | leak (direct URL) | **Fixed**: Landing event lookup uses the same scope |
| 5 | Events admin list | `src/lib/events-server.ts:57` | Unscoped, limit 200 | cosmetic (staff only) | **Fixed**: admin events list was already scoped by program for admins; a super-admin saw every brand. It now follows the host's brand (`filterRowsToBrand`, tested); master still sees all |
| 6 | Root page `/` login CTA | `src/app/page.tsx` | `getJoinablePrograms()` lists every program for "No account found" | leak | **Fixed**: `/` login CTA filters by host brand (`getHostBrandSlugs`) |
| 7 | Login "No account found" list | `src/app/login` (same list) | All programs | leak | **Fixed**: `/login` CTA list filters by host brand |
| 8 | Dashboard program switcher and layout | `src/app/dashboard/layout.tsx:281,590,952` | `getJoinablePrograms()` feeds nav, tutor availability, program pickers | leak | **Fixed**: Layout switcher, grant switcher, preview menu and dynamic orgs filter by the viewer's brand; only master crosses (`getViewerBrandSlugs`) |
| 9 | Marketing self-heal | `src/app/dashboard/layout.tsx:65-90`, `dashboard/page.tsx:156` | Enrolled learner on marketing context is sent to their home program, any brand | leak | **Fixed**: Marketing self-heal skips out-of-brand enrollments on a brand host; `/dashboard` and `switch-program` refuse them (no loop) |
| 10 | Join pages `/join/[slug]` | `src/app/join/[slug]/page.tsx` | Slug from `getJoinablePrograms()`, any brand on any host | leak | **Fixed**: `/join/[slug]` 404s other-brand programs, short-link homes and track homes |
| 11 | Apply forms `/apply/*` | `src/app/apply/*` | Static per-program forms, any host | cosmetic | **Fixed**: `/apply/*` 404s off-brand (`sbft` is BGC; the rest BCC; generic form by its program) |
| 12 | Campaign landing pages | `src/app/bcc/[slug]`, `src/app/[program]/[slug]`, `landing-view.tsx` | Resolved by slug, no host check; `/bcc/` prefix is BCC-named | leak (direct URL) | **Fixed**: Landing views 404 other-brand pages (program-less pages count as BCC), before the canonical redirect |
| 13 | Surveys public and enrolled | `src/app/survey/[id]`, `src/app/dashboard/survey/[id]` | `getEveryProgramConfig()` used to resolve by id | cosmetic | **Fixed**: page chrome already shows the survey's own organization, no cross-listing seen; the hardcoded "BCC Academy" tab title and link preview now follow the host brand (`surveySiteName`, tested). Authenticated `dashboard/survey` carries no brand text |
| 14 | Announcements and What's New | `dashboard/page.tsx:614`, `src/lib/whats-new.ts:93` | Verify: filter on `program_id` or enrolled tracks | verify | **Verified**: both feeds filter `.eq("program_id", ...)` (test in `whats-new.test.ts`). Feed keys are React keys only, nothing persisted, so no brand key is needed. |
| 15 | AI Tutor | `src/app/api/tutor/route.ts` | Scoped by `getProgram()` and enrolled tracks; on the marketing context falls back to `program.tracks[0]` | cosmetic | **Verified**: `/api/tutor` gates on `isTutorAvailable` before the `tracks[0]` fallback; marketing and bgc have no `tutorConfig` (test in `tutor-brand.test.ts`). |
| 16 | Emails: links | `src/lib/link-origin.ts` | Origin from request host: brand-correct already | none | None |
| 17 | Emails: sender copy | `src/lib/email.ts`, `src/lib/email-brand.ts` | Footer linked to wearebcc.org with BCC copy for all mail | cosmetic | **Fixed**: learner senders take `org` (from `programs.org`); footer, logo and From display name follow it (BGC: Black Girls Code, text header, no BCC copy). Staff and internal mail stay BCC. Unknown org falls back to BCC |
| 18 | Sitemap and robots | `src/app/sitemap.ts`, `robots.ts`, `src/lib/site-meta.ts` | Hardcoded `bccacademy.io` URLs, BCC apply pages | cosmetic | **Fixed**: per-host. BGC host lists its own origin with `/events`, `/login`, legal pages and no BCC apply pages; BCC host lists its own origin; apex unchanged. Verified with Host headers |
| 19 | Search | none found | No cross-program search surface in learner app | none | None |
| 20 | Switch-program API | `src/app/api/switch-program/route.ts:55` | Allowlist is all programs | leak (staff only) | **Fixed**: `/api/switch-program` allowlist filtered by viewer brand |
| 21 | Admin lists | `admin/page.tsx:727,742`, `actions-access.ts:119` | Program pickers list every program | cosmetic (staff only) | **Fixed**: the admin and switcher pickers already follow the host brand; the master program-access picker is now grouped by org (`groupProgramsByOrg`, tested), nothing hidden |
| 22 | Cron: daily snapshot, sentinel | `api/cron/*`, `getEveryProgramConfig()` | Platform-wide by design | none | None (internal) |
| 23 | Auth redirect | `src/app/auth/callback/route.ts` | Host-based; verify cross-brand login lands on the right brand | verify | **Fixed**: callback had no brand guard, so a BGC learner signing in on learn.wearebcc.org was redirected into a BCC shell. Now they are signed out and sent to their own brand's login (`crossBrandOrigin`, tested). Staff, admins and master are not bounced. Real-domain test still waits on DNS. |
| 24 | Opengraph/icon/title | `src/app/layout.tsx`, `opengraph-image.tsx`, `icon.tsx`, login, auth/confirm, join | BCC Academy branding on every host | cosmetic | **Fixed**: root metadata, OG card (cream, Patika, five-color stripe) and icon (orange) follow the host brand; sign-in and join titles use the brand name. Survey titles close with row 13. Still BCC: static `manifest.json` and the OG `alt` text |

## Headlines

- 11 surfaces can leak content or people across brands (rows 1, 2, 3, 4, 6, 7, 8, 9, 10, 12, 20). All 11 are now closed (rows 1 and 2 in #1560, the rest in the brand-leaks PR), plus row 11 (apply). Still open: cosmetic rows 5, 13, 17, 18, 21 (partly: the admin page pickers follow the viewer's brand), 24; verify rows 14 and 23; rows 16, 19, 22 need nothing.
- Rule applied: only the master tier (`isMasterEmail`) crosses brands. super_admin and staff stay inside the host's brand. Public pages (events, landing, join, apply, login) use the host alone, so master users see them as a visitor would; the dashboard layout, switchers and `switch-program` exempt master. Apex and previews are unscoped.
- Worst three still open: (a) the dashboard layout and `getJoinablePrograms()` feeding nav, switcher and login CTA (rows 6 to 8), (b) event detail and landing fallbacks that open any brand's event by URL (rows 3 and 4), (c) the landing pages and join/apply routes that never check the host brand (rows 10 to 12).
- Suggested order: finish the brand filter on `getJoinablePrograms()` consumers, then the slug-based direct URL checks, then email footer and sitemap.

## Pre-existing items found, not changed

- `getProgramId()` throws on the marketing context (no `programs` row); callers wrap it in try/catch (`currentProgramIdOrNull`). Brand scope removes that need for the events pages.
- Field Ready (`FIELD_READY_SLUG`) has no domain; it is `org = 'bcc'` by migration default.
