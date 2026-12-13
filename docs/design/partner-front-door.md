# Partner white-label front door

Status: proposal, nothing built. No migration in this document is applied, and no app code changes with it.

## Goal

The ecosystem plan has one LXP hub with a front door per organization: learn.wearebgc.org and learn.wearebcc.org today, partner doors later (for example learn.somepartner.org). A partner gets its own host, logo, colors, sign-in emails, events feed and catalog slice, all served by the same Vercel project and the same Supabase database. This document describes how to get there from the code we have, in the smallest steps that keep BGC and BCC working the whole way.

## How brand resolution works today

A brand is the owning organization tagged on a program. `programs.org` is a NOT NULL text column with a `check (org in ('bcc','bgc'))` constraint and default `'bcc'` (`supabase/migrations/20261205010000_programs_org_tag.sql`). Admin-created programs carry the tag too, so scope follows the data.

Host to brand is a hardcoded two-entry map, `BRAND_HOSTS`, in `src/lib/programs/brand.ts`. `brandForHost` strips the port and returns `bcc`, `bgc` or `null`. A null brand means the host is not a front door (the bccacademy.io apex, preview URLs, localhost) and nothing is scoped. `brandForHeaders` prefers `x-forwarded-host` over `host`. The `Org` type itself is the literal union `"bcc" | "bgc"` in `src/lib/programs/org.ts`, with `ORG_LABELS` beside it.

Host to program is a separate map, `DOMAIN_MAP` in `src/lib/programs/index.ts`. learn.wearebgc.org maps to the `bgc` program. learn.wearebcc.org maps to the marketing pseudo-program, which has no `programs` row and therefore shows everything unless a brand filter is applied. `src/proxy.ts` calls `getProgramByDomain(host)`, writes `x-program-slug` and the `program-slug` cookie, and 308-redirects stray `*.bccacademy.io` subdomains to the apex. Auth cookies use `authCookieDomain`, which only widens to `.bccacademy.io`; learn.* hosts keep host-only cookies, so a session on one door does not exist on another.

Enforcement is application-side. `src/lib/programs/brand-server.ts` builds the per-request program set (`getViewerBrandSlugs`, `getHostBrandSlugs`) and exposes guards that 404 out-of-brand content (`requireProgramInHostBrand`, `requireOrgInHostBrand`, `requireProgramIdInHostBrand`). `confinedBrand` confines everyone except the master tier, which is email-gated (`isMasterEmail`, `src/lib/auth/admins.ts`, `docs/access-control.md`). `crossBrandOrigin` bounces a learner who signs in on the other brand's host. `docs/brand-split-audit.md` lists the 24 surfaces and what closed each.

Brand also reaches four presentation points. Email: `src/lib/email-brand.ts` keys display name, footer, site link and logo on `Org`, while the sending address stays the one verified in Resend (`RESEND_FROM_ADDRESS`, `src/lib/email.ts`). Events skin: `eventsSkinForBrand` and `data-events-skin` tokens in `globals.css`. Metadata: per-host sitemap, robots, OG card and icon (rows 18 and 24 of the audit). Public feed: `/api/public/events?brand=` with CORS allowed only for the four wearebcc.org and wearebgc.org origins (`src/lib/public-feed-cors.ts`, `docs/public-events-feed.md`).

The consequence for a partner: every one of these is a code constant. A third brand today means editing five files and a CHECK constraint, then deploying. That is fine for two brands and wrong for the third.

## Generalizing brand to an orgs table

Replace the literal union with a row. One `orgs` table holds what is currently scattered across `BRAND_HOSTS`, `BRAND_ORIGINS`, `ORG_LABELS`, `EMAIL_BRANDS`, `BRAND_EVENTS_SKINS` and the CORS list. Proposed shape, not applied:

```sql
create table orgs (
  slug            text primary key check (slug ~ '^[a-z][a-z0-9-]{1,30}$'),
  name            text not null,
  kind            text not null default 'partner' check (kind in ('owner','partner')),
  status          text not null default 'draft' check (status in ('draft','live','paused')),
  primary_host    text not null unique,          -- learn.partner.org, lowercase, no port
  extra_hosts     text[] not null default '{}',  -- optional aliases, redirected to primary
  theme           jsonb not null default '{}',   -- token overrides: primary, ink, paper, radius
  logo_url        text,                          -- site header, SVG or PNG on Blob
  email_logo_url  text,                          -- PNG only, email clients strip SVG
  email_from_name text not null,
  email_from_addr text,                          -- null = shared verified sender
  email_reply_to  text,
  site_url        text not null,                 -- partner marketing site, footer link
  feed_origins    text[] not null default '{}',  -- CORS allowlist for the events feed
  created_at      timestamptz not null default now()
);

alter table programs add column org_slug text references orgs(slug);
-- backfill from programs.org, then set not null and drop the CHECK on programs.org
```

`bcc` and `bgc` become the first two rows with `kind = 'owner'`, seeded from the current constants, so behavior does not change on day one. `programs.org` keeps working during the move: the first release adds `org_slug`, backfills it, and reads from it, while `org` stays as a mirror until nothing reads it. `Org` in TypeScript becomes `string`, validated against a cached lookup, and `isOrg` becomes "exists in orgs".

Host lookup is the one hot path. `brandForHost` is called from `proxy.ts` on every request, and the proxy runs at the edge where it cannot do a cold Supabase read per request. Two options. The simple one keeps a generated `hosts.json` in the repo (built from `orgs` by a script) and bundles it, so a new partner needs a deploy. The better one stores the host table in Vercel Edge Config, written by an admin action when a partner goes live, so the proxy reads it in under a millisecond with no deploy. I recommend Edge Config, with the `orgs` table as the source of truth and the admin action as the only writer. If Edge Config is unavailable the proxy falls back to the bundled owner hosts, so BGC and BCC never go dark.

The program for a host stops being `DOMAIN_MAP`. A partner door resolves to a brand, and the brand's programs come from `programs.org_slug`, exactly as the BCC host works today. `DOMAIN_MAP` keeps only the owner hosts and the apex.

Theme is a bounded set of tokens, not free CSS. The repo already has `--primary`, ink, rule, paper and surface tokens that programs override (`DESIGN.md`). A partner supplies a primary color, an optional accent, a logo and a radius preset, validated for contrast against the paper color before save (a failing pair is rejected, not rendered). The layout, type ramp and components stay ours. This keeps every partner door accessible and keeps us from maintaining one design per partner.

The catalog slice is already the programs that carry the org tag. Courses are DB-driven (`track_overrides` keyed by program), so a partner catalog is whatever programs and tracks that org owns. A partner that wants BCC content gets it by copy (a course duplicated into the partner's program) rather than by sharing a track row, so edits on either side never leak across. Shared read-only content is possible later but is a separate decision (see open questions).

## Adding a domain

Vercel: add the host to the `learning-portal` project (Project Settings, Domains, or `vercel domains add`). The partner owns DNS, so they create a CNAME from `learn.partner.org` to `cname.vercel-dns.com` (or the project-specific value Vercel shows) and Vercel issues the certificate once the record resolves. This is the same IT dependency we already have for the BGC door (see the events directory status in project notes), so the first step on any partner is asking their IT for one DNS record, and it is the slowest step. Domains can also be added by the Vercel API, which would let an admin action drive it later; the first partners do it by hand.

Supabase Auth: the sign-in link and the typed code are both sent by our app through Resend, but the session exchange still goes through Supabase, which validates the redirect target. Add `https://learn.partner.org/**` to Authentication, URL Configuration, Redirect URLs on the prod project. Site URL stays as is. Each partner host needs its own entry, and a wildcard such as `https://*.partner.org/**` is acceptable only when we control the zone. Because cookies are host-scoped, a partner door needs no cookie-domain change; `authCookieDomain` correctly returns undefined for it.

Mail sending: verify the partner's sending domain in Resend only if they want mail from their own address (SPF, DKIM, DMARC records on their DNS). Otherwise mail goes from the shared verified sender with the partner's display name, which is what BGC does today. The Reply-To can still be the partner's own address.

Legacy handling: `proxy.ts` must treat a partner host that is not `live` as unknown, so a half-configured door serves a 404 rather than falling through to the default program and exposing a second copy of the app (the exact problem the `CANONICAL_HOST` redirect was written to stop).

## Data isolation and RLS

The honest state today: scoping is enforced in the application, not in Postgres. The app reaches the database mostly through the service client (`createServiceClient`, over 500 call sites), which bypasses RLS, and then filters by program. The brand guards in `brand-server.ts` are the isolation layer. RLS exists and matters for the browser client and as defense in depth, but it is keyed by role and own-row (for example `students` read-own-or-staff, `current_user_is_staff()` in `20260626120000_students_select_own_or_staff.sql`), not by org.

For a partner this is acceptable at the learner level and not acceptable at the partner-admin level. A learner on a partner door only ever sees their own rows plus catalog content already filtered by org. A partner admin is the risk, because admins read other people's rows. Today an `admin` is scoped to a program through `staff_program_access` and `instructor_tracks`. A partner admin has to be scoped to an org, which can span several programs.

Proposal, in three layers:

1. Add `org_slug` to the staff grant. A partner admin gets a grant of `(student_id, org_slug)` and every admin query resolves "my programs" as the set of programs where `org_slug` matches. The existing `getViewerBrandSlugs` already does this for the host; the new piece is making it also bound the staff member's grants, so a partner admin cannot widen scope by changing host or cookie. Master stays the only tier that crosses orgs, using the same `isMasterEmail` gate and the same `confinedBrand` rule, which already says only master leaves the host's brand.
2. Add a `current_user_org_slugs()` SECURITY DEFINER helper (same pattern as `current_user_is_staff()`, to avoid policy recursion) and write RLS on the learner-data tables that join through `program_id`: `student_tracks`, `attendance`, `submissions`, `reflections`, `event_registrations`, `event_attendees`, `activity_events`. Policy shape: staff can read a row when its program belongs to an org in their set. This does not replace the app guards. It makes a missed guard fail closed for any query made with the user's own client.
3. A test, not a promise. Extend the brand-leak tests so every new org-scoped query has a case with two orgs and asserts the second org's row never appears. The audit method in `docs/brand-split-audit.md` (list surfaces, grep consumers) is the checklist for a partner launch, and the Sentinel (`src/lib/sentinel/`) gets one new invariant: no student row enrolled in a program outside the org of the host they are enrolled through, and no staff grant that spans orgs unless the holder is master.

The one-person-one-org question matters here and is in the open questions: `students` has one row per auth user, so a person who is both a BCC learner and a partner learner is a single row with one `program_id`. The current rule bounces them to their own door. That works while orgs are exclusive.

## Emails and the public events feed

Emails: `emailBrandFor(org)` already takes an org and returns name, blurb, site and logo. It becomes a lookup of the `orgs` row (cached per request) instead of a two-entry record, with the same fallback to BCC when the org is unknown. `fromAddressFor` already swaps the display name over a verified address, so a partner without their own domain works with no DNS. Learner mail already receives `org` from `programs.org`; the change is the source of that value, not the call sites. Links come from `link-origin.ts`, which is host-derived, so a partner learner's magic link and code point at the partner door. One gap to close at launch: emails sent from a cron or admin action have no request host, so they must build links from `orgs.primary_host` of the learner's program, not from a default.

Events feed: `GET /api/public/events` already accepts `brand=` and returns events from every program whose org matches, with `register_url` always absolute on the owning brand's host. With `orgs`, `brand` becomes any live org slug, `BRAND_ORIGINS` becomes `https://${primary_host}`, and the CORS allowlist in `public-feed-cors.ts` becomes the union of `orgs.feed_origins` for the requested org (and for owners, the current four origins), so a partner's marketing site can read its own feed and no one else's. On a partner host the brand comes from the host, as it does today, and a mismatching `brand` is a 404. The existing rate limit (60 per minute per IP) and cache headers stay. Per-org feed caching keys on the brand param already.

## What a partner admin can and cannot do

Can: edit content (tracks, sessions, events) inside programs their org already has, enroll people and run cohorts; invite and allowlist people into those programs; read rosters, attendance, submissions and survey results for those programs; edit their org's logo, primary color and sender display name within the validated bounds; export their own data; use "preview as student" for their own programs.

Cannot: see or switch to any program outside their org; assign roles above admin or manage other people's credentials (master only, per `canManageRoles`); change the host, add domains, or change DNS or sender-domain settings (our team does these); edit theme beyond the allowed tokens or inject CSS or scripts; reach platform health, Sentinel or any master-only surface; create programs or tracks in v1 (see Decisions); create another org; run cross-org analytics; see staff or learners of other orgs in people search; delete anything that has data (hide only, as for courses today).

Every new admin surface and action must be gated on `isPreviewingAsStudent` and on the org grant, following the existing rule that preview is a real restriction.

## Rollout steps

1. Orgs table and backfill. Create `orgs`, seed `bcc` and `bgc` from the current constants, add `programs.org_slug` and backfill. Ship with reads still going through the old constants behind the same function signatures, so this step changes nothing visible. Migration applied by Fonz to prod, not by a worker.
2. Replace constants with lookups. `brandForHost`, `BRAND_ORIGINS`, `emailBrandFor`, `eventsSkinForBrand`, CORS and the `Org` type read the `orgs` cache. Edge Config holds hosts for the proxy. Parity tests assert BGC and BCC behave byte for byte as before.
3. Org-scoped staff grants and RLS. Add the grant column, the SECURITY DEFINER helper and the policies above, plus the Sentinel invariant and the two-org leak tests.
4. Admin: Organizations page (master only). Create an org, set theme, logo, sender name, feed origins, status. Contrast check on save. "Go live" writes the host to Edge Config.
5. First partner, end to end, staged (no partner is named yet, so these steps stay generic and start once one is). Create the org as `draft`, add the Vercel domain and the Supabase redirect URL, receive the partner's CNAME, flip to `live`, run the brand-split audit checklist against the new host (sign in, wrong-door bounce, events, emails, sitemap, OG), then invite their admin.
6. Document the runbook in `docs/runbooks/partner-onboarding.md` and repeat per partner.

Steps 1 and 2 are the only ones that touch code paths BGC and BCC depend on, so they go first and alone, each as its own PR with the parity tests. Steps 3 and 4 can run in parallel as two workers. Step 5 is mostly waiting on the partner's IT.

## Cost

Engineering is the real cost: roughly two weeks of agent and review time for steps 1 to 4, then about a day of ours per partner afterward (mostly the DNS wait and the audit pass). Platform cost is small. A Vercel domain on a Pro project has no per-domain fee, and the certificate is included. Supabase redirect URLs are configuration, not billed. Edge Config is included on Pro with generous read limits for a table this small. Resend charges by volume and verified-domain count, so a partner with its own sender domain counts against the plan's domain limit; confirm the current limit before promising custom senders to more than a few partners. Storage for a logo is negligible on Blob. Supabase compute is shared, so a large partner cohort raises the one database bill we already carry; that, not domains, is what to price into a partner agreement. These figures reflect plan terms as I understand them and should be rechecked in the Vercel, Supabase and Resend dashboards before quoting a partner.

## Risks

A missed brand guard on a new surface leaks one org's data to another. The mitigation is layered (app guards, RLS, Sentinel, tests), but the audit is the thing that has worked, so every launch reruns it. Edge Config drift from the `orgs` table would route a host wrongly; the admin action is the only writer and a Sentinel check compares the two. A partner on an odd DNS setup (apex domain, CNAME flattening limits) can delay launch; require a subdomain. Reusing the `students` single-row model means a person cannot be in two orgs cleanly until that is settled.

## Decisions

Decided by Fonz on 2026-12-13.

Partner admins do not create programs in v1. They edit content, enroll people and run cohorts inside programs their org already has. New programs are created by master, who runs the AI generator on the partner's behalf, so the admin course builder's create and generate actions stay gated to master and no partner AI usage reaches our gateway bill. The `current_user_org_slugs()` policies and the admin gating above therefore only need to cover edit and enroll actions in v1.

Later, self-serve program creation becomes a per-org opt-in flag on `orgs` (for example `self_serve_programs boolean`), with a monthly AI budget cap per org, billed to the partner. That needs usage metering per org on the AI gateway calls (`src/lib/course-import/generate.ts` and the tutor route) and a hard stop at the cap. It is out of scope for steps 1 to 5.

The pilot partner is not known yet. Rollout starts once one is named; until then the rollout steps stay generic.

## Open questions for Fonz

1. Is a person ever in two orgs at once (a BCC learner who is also a partner's learner)? Today the answer is no and they bounce to their own door. Allowing both needs enrollment to carry the org, not the student row.
2. Can a partner see any BCC or BGC catalog content? My default is copy-only, no sharing. Shared read-only courses are possible but mean one edit shows up in several orgs.
3. Who pays for and owns the partner's custom sender domain, if they want one? Default proposed: shared sender with their display name, custom domain only on request.
4. Do we want partner pages on a subdomain of ours (partner.bccacademy.io) as a fast path before their DNS is ready, or only their own domain? Using ours conflicts with the current rule that bccacademy.io subdomains redirect to the apex.
5. Pricing: is a partner door priced under the existing per-cohort sheet or as a separate platform fee, given the database and support cost sits with us?
6. Data ownership and exit: if a partner leaves, do we export and delete their org's rows, and is that written into the agreement before the first door goes live?
