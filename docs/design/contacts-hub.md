# Contacts hub: contacts live in Supabase and sync out

Status: proposal, for review. Decisions of 2026-12-15 (consent, minors, Hivebrite import, CAPTCHA) are recorded in the Decisions section at the end. Goal: #1422 (Hub: contacts in Supabase). Nothing here is applied to prod, and no app code ships with this document. The SQL below is a proposal, not a migration.

## Summary

One `contacts` table in the LXP Supabase project becomes the source of truth for people across BGC and BCC: learners, event registrants, applicants, volunteers and partners. Every outside system (Mailchimp today, a CRM later) is a destination fed from a sync queue. We already ship half of that queue (#1423, `contact_sync_outbox`), so this design extends it instead of replacing it.

The decisions I am asking you to approve: email is unique per brand, not globally; contacts are written by one app-level function that also enqueues the sync event, not by database triggers; and minors become marketing contacts only with guardian consent (decided 2026-12-15). The open questions are batched at the end.

## 1. Current state

People are spread across eight places, and none of them is a contact record. Each was built for one job.

**Learner accounts.** `students` is the account and profile table, keyed by the Supabase auth user id (`supabase/migrations/_catch_up.sql`). It carries email, name, role, program, cohort, and later additions for `date_of_birth`, `location`, `education_level` (`student_profile_fields.sql`), `zip` and `state` (`student_zip_state.sql`), plus `is_staff` and `is_test`. Email has a plain index (`students_email_idx.sql`) and no unique constraint on lowercase email. Rows are written from five places: `src/app/auth/callback/route.ts` (two upserts), `src/lib/auth/session.ts`, `src/app/dashboard/admin/actions-students.ts` and `src/app/events/[slug]/register/quick-actions.ts`.

**Enrollments.** `student_tracks` (unique on `student_id, track_slug`, with a `program_id`) links a learner to a course. It tells us a person is in a program, but program membership is not consent to be marketed to.

**Invite and allowlist state.** `allowed_signup_emails` (primary key `email, program_slug`) and `invites` (`invites.sql`, unique on lowercase email per track) hold people who have no account yet. These are real contacts that exist only as gate rows.

**Applications.** `application_submissions` (`applications.sql`, written in `src/app/apply/[slug]/actions.ts`) holds applicant email and answers. Older applications and surveys live in `public_survey_responses`, unique on `program_id, survey_type, email`.

**Event registrations.** `event_registrations` stores the parent or guardian (name, email, phone, city, zip, heard-about) and `event_attendees` stores one row per child, including date of birth, school, allergies, emergency contact and race or ethnicity (`events_phase1.sql`). The registrant is the adult; the children are not accounts. Writes go through the `register_event_attendees` function (`events_seat_locking.sql`) called from `src/app/events/[slug]/register/actions.ts` and `quick-actions.ts`. The Eventbrite funnel (`src/app/api/eventbrite/`, `docs/eventbrite-webhook.md`) provisions a registrant and allowlist row from an order.

**Hivebrite.** BGC events live in Hivebrite today, and its member list may too. `src/app/dashboard/admin/events/[id]/import/` and `src/lib/events-overlay.ts` read event pages from it. We import events, not people, and I have not seen a Hivebrite people export. That is an open question below.

**Mailchimp.** `src/lib/mailchimp.ts` is the only outside destination. It subscribes with `status_if_new: "subscribed"`, which is an opt-in default we should revisit (section 3). It accepts only `catalyst`, `beyond-code-centers` and `forte`, never BGC (`SYNCED_PROGRAMS`). The Sentinel check `src/lib/sentinel/contact-count.ts` compares distinct learner emails against the audience size.

**The sync queue.** `contact_sync_outbox` (`20261206000000_contact_sync_outbox.sql`) and `src/lib/contact-sync/` already implement a one-row-per-contact-and-destination outbox, retries with backoff capped at six hours, a `dead` status after six attempts, and a `Destination` interface (`accepts`, `deliver`). Its callers are `src/lib/email.ts`, the auth callback, admin student creation, the survey action and the Home for Summer application. `docs/contact-sync-queue.md` documents it. Its limits are the reason for this proposal: the payload is just email, name and program slug, there is no contact id, no brand, no consent, no event types and no unsubscribe path. I could not confirm from the repo whether this migration is applied to prod.

**Resend.** `src/lib/email.ts` sends transactional mail only. I found no Resend audience or list in the code, so there is nothing to migrate there.

**Volunteers and partners.** I found no table for either. If they are tracked at all, it is outside the LXP, so they are new contact sources and not migrations.

The practical problem: the same person can be a learner, a parent registrant and a newsletter subscriber in three tables with three spellings of their email, and nothing says which brand they belong to or whether they agreed to be contacted.

## 2. Proposed schema

### 2.1 Uniqueness: per brand

I propose `unique (brand, lower(email))`, not global email uniqueness.

BCC and BGC are separate organizations with separate audiences, separate consent, and, for BGC, a minor-heavy population. A person who attends a BGC event and a BCC course has two relationships. Unsubscribing from BGC must not unsubscribe them from BCC, and a BGC deletion request must not silently delete a BCC learner. A global key would force one consent state per person, and it would make the master-only boundary meaningless because every row would belong to both worlds. This matches how `programs.org` already scopes everything and how `brandForHost` scopes requests (`src/lib/programs/brand.ts`).

The cost is that cross-brand analytics ("how many people touch both?") needs a join on normalized email. That is acceptable: it is a master-only report, and the join is cheap. If we ever need a durable cross-brand person id, we add a nullable `person_id` later without changing the key.

Brand comes from the program: `programs.org`, resolved with the existing `orgForProgram`. A contact with no program (a volunteer or partner added by an admin) takes the brand of the admin's current context, and the admin UI must say which.

### 2.2 Tables

```sql
-- PROPOSED, not applied. Service-role writes only.

create table contacts (
  id uuid primary key default gen_random_uuid(),
  brand text not null check (brand in ('bcc', 'bgc')),
  email text not null,
  email_norm text generated always as (lower(btrim(email))) stored,
  first_name text,
  last_name text,
  phone text,
  city_state text,
  zip text,
  -- Roles are additive: a person can be learner and volunteer.
  roles text[] not null default '{}'
    check (roles <@ array['learner','registrant','applicant','volunteer','partner','staff','other']),
  student_id uuid references students(id) on delete set null,
  -- Safety flags.
  is_minor boolean not null default false,   -- true blocks all marketing destinations
  is_test boolean not null default false,    -- never synced
  -- Consent (section 2.4), per channel, with evidence.
  marketing_status text not null default 'unknown'
    check (marketing_status in ('unknown', 'opted_in', 'unsubscribed', 'suppressed')),
  marketing_status_at timestamptz,
  marketing_basis text,                      -- e.g. 'event_form_checkbox', 'newsletter_signup', 'admin_import'
  marketing_source_id uuid,                  -- contact_sources row that granted or revoked it
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  deleted_at timestamptz,                    -- soft delete, see section 6
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand, email_norm)
);

create index contacts_student_idx on contacts (student_id) where student_id is not null;
create index contacts_brand_status_idx on contacts (brand, marketing_status) where deleted_at is null;

-- Every fact about where a contact came from. Append-only.
create table contact_sources (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references contacts(id) on delete cascade,
  source_type text not null
    check (source_type in ('signup','admin_add','invite','allowlist','application','survey',
                           'event_registration','eventbrite','hivebrite_import','csv_import','crm_pull')),
  -- The upstream row, so a source is traceable and re-runs are idempotent.
  source_table text,
  source_ref text,
  program_id uuid references programs(id),
  consent_snapshot jsonb,                    -- exact wording and checkbox state shown, when consent was captured
  created_at timestamptz not null default now(),
  unique (source_type, source_table, source_ref)
);

create index contact_sources_contact_idx on contact_sources (contact_id);

-- Hashes of emails that must never be re-added or re-synced (unsubscribes, deletions).
create table contact_suppressions (
  brand text not null check (brand in ('bcc', 'bgc')),
  email_hash text not null,                  -- sha256 of email_norm, no plaintext
  reason text not null check (reason in ('unsubscribed', 'deletion_request', 'bounced', 'complaint')),
  created_at timestamptz not null default now(),
  primary key (brand, email_hash)
);

alter table contacts enable row level security;
alter table contact_sources enable row level security;
alter table contact_suppressions enable row level security;
```

`contacts` deliberately holds contact fields only. Anything sensitive about a learner (date of birth, grades, submissions, survey answers, tutor messages) stays in its own table. A contact can point to `students` through `student_id`, but the contact never copies learner records.

### 2.3 Dedupe rules

Normalization is `lower(btrim(email))` and nothing cleverer. I do not strip Gmail dots or plus tags: `a+bgc@gmail.com` is a legitimate separate address and the memory note "two emails, two people" applies. Two rows that look like the same human stay two contacts. We do not auto-merge across different emails.

On upsert for a known `(brand, email_norm)`: names and phone fill only when the stored value is empty or the new source is more authoritative (account profile beats form entry beats import). Roles are unioned. `last_seen_at` moves forward. `is_minor` only turns on, never off, without a master action. `marketing_status` follows the consent rules in 2.4, never plain last-write-wins.

Merging two contacts is an explicit master action, logged in `admin_access_log`, and out of scope for v1.

### 2.4 Consent

Consent is stored per contact with evidence, because a CRM or Mailchimp will ask "why is this person on the list?" and we need to answer.

`marketing_status` has four values. `unknown` is the default and means we may send transactional mail (login codes, event confirmations, reminders for something they registered for) but nothing promotional. `opted_in` requires a recorded `marketing_basis` and a `consent_snapshot` of the checkbox and wording. `unsubscribed` is set by an unsubscribe link, a Mailchimp unsubscribe webhook, or an admin. `suppressed` is the hard stop used for deletion requests, bounces and complaints, and it is mirrored in `contact_suppressions` so a backfill or import cannot resurrect it.

Precedence is simple: `suppressed` beats `unsubscribed` beats `opted_in` beats `unknown`, and only an explicit new opt-in recorded after an unsubscribe can move someone back up, never an import. This is a deliberate change from the old behavior, where `pushMailchimpContact` subscribed everyone who signed up to a synced program with no checkbox. Decided 2026-12-15: signing up does not count as marketing consent (decision 1 below). Nothing syncs unless `marketing_status` is `opted_in`, and the queue and the Mailchimp adapter both enforce it.

### 2.5 RLS

Every new table is service role only: RLS on, no policies, the same pattern as `contact_sync_outbox`, `invites` and `public_survey_responses`. No browser client reads contacts. All access goes through server actions that call `createServiceClient`.

Brand scoping is enforced in the application layer, because the service role bypasses RLS. Concretely, every contacts query goes through one helper that takes a required `brand` argument and adds `.eq("brand", brand)`, with the brand derived from the request via `brandForHeaders` or the admin's program scope (`programIdsForBrand`). Reading across brands requires `isMasterEmail` (`src/lib/auth/admins.ts`), matching the existing rule that master is the only tier above `super_admin` for organizations. A `super_admin` on one brand's host sees only that brand, consistent with #1577. Hosts with no brand (apex, previews, localhost) must not fall through to "all brands" for non-master users; the helper fails closed with an empty result, as `programIdsForBrand` already does.

If we later expose contacts to a browser client, we add RLS policies keyed on a brand claim then. For v1 there is no reason to.

## 3. Sync queue

### 3.1 Extend the existing outbox

`contact_sync_outbox` stays, because it works and is already in the Sentinel check. I propose these additive changes (a new migration, not a rewrite):

```sql
-- PROPOSED, not applied.
alter table contact_sync_outbox
  add column contact_id uuid references contacts(id) on delete cascade,
  add column event_type text not null default 'contact.upserted'
    check (event_type in ('contact.upserted', 'contact.unsubscribed', 'contact.deleted')),
  add column idempotency_key text,
  add column dead_at timestamptz,
  add column delivered_at timestamptz;

-- Replace one-row-per-contact with one-row-per-event so an unsubscribe is never
-- swallowed by a later upsert for the same person.
alter table contact_sync_outbox drop constraint contact_sync_outbox_destination_contact_key_key;
create unique index contact_sync_outbox_idem_idx
  on contact_sync_outbox (destination, idempotency_key) where idempotency_key is not null;
```

The change from "one row per contact and destination" to "one row per event" matters. Today a second enqueue merges into the first row, which is fine for name backfills but would let a pending `contact.upserted` overwrite or hide a `contact.unsubscribed`. Events must be ordered per contact, and unsubscribes and deletions must jump the line.

The payload stops being a copy of the contact. It carries only the contact id and event type; the worker loads the current contact when it delivers. That keeps the queue free of stale personal data, and it means a deletion request really removes what was queued (the delivery loads nothing and sends a delete or no-op).

### 3.2 Events and idempotency

Two core events, plus one for erasure.

`contact.upserted` means "this contact's synced fields or consent changed". Its idempotency key is `{contact_id}:{updated_at epoch ms}`, so a retry of the same state is a no-op and a newer state produces a new event. Adapters must treat delivery as a full upsert by email (Mailchimp already does, using `PUT /members/{md5(email)}`), so delivering twice is harmless.

`contact.unsubscribed` means "stop marketing this person". Its key is `{contact_id}:unsub:{marketing_status_at}`. It is delivered ahead of any pending upsert for the same contact (ordering by `event_type` priority, then `created_at`), and any pending `contact.upserted` for that contact is cancelled when the unsubscribe is written.

`contact.deleted` means "erase this person downstream". It carries the email hash and nothing else personal. See section 6.

The worker keeps the current rules: transient failures (network, 429, 5xx) retry at 2, 4, 8 minutes and so on up to six hours; permanent failures go straight to `dead`; six attempts and the row is dead. Per-contact ordering means a dead `upserted` does not block a later `unsubscribed` for the same destination, but an unsubscribe that goes dead must page someone, because that is a compliance failure and not a data-quality one. The Sentinel check gets a second rule: any dead `contact.unsubscribed` or `contact.deleted` is a red row, not a threshold.

Dead-letter handling is a master-only admin view (not yet built) listing dead events by destination with a "retry" button that re-arms the row, replacing today's `select * ... where status = 'dead'` runbook.

### 3.3 Provider adapter interface

The existing `Destination` type is nearly right. I propose widening it so a CRM is one file:

```ts
// PROPOSED sketch. Lives in src/lib/contact-sync/types.ts.
export type SyncContact = {
  id: string;
  brand: "bcc" | "bgc";
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  roles: string[];
  programSlugs: string[];
  marketingStatus: "unknown" | "opted_in" | "unsubscribed" | "suppressed";
};

export type SyncEvent =
  | { type: "contact.upserted"; contact: SyncContact }
  | { type: "contact.unsubscribed"; contact: SyncContact }
  | { type: "contact.deleted"; emailHash: string; brand: "bcc" | "bgc" };

export interface Destination {
  name: string;                                   // 'mailchimp', 'hubspot', 'salesforce'
  /** Cheap, pure gate. Brand and consent rules live here, not in callers. */
  accepts(event: SyncEvent): boolean;
  /** Must be idempotent for the same event. Must never throw: return a result. */
  deliver(event: SyncEvent): Promise<DeliveryResult>;
}
```

`DeliveryResult` stays as is (`ok`, `skipped`, `retry`, `fail`). An adapter declares what it can do with each event; a CRM with no unsubscribe concept maps it to a "do not email" field. Adding HubSpot, Salesforce or anything else is: write the adapter, add it to `DESTINATIONS`, set its env keys, and optionally map brands to separate accounts. No caller changes.

The Mailchimp program rule (`SYNCED_PROGRAMS`, never BGC) becomes a brand rule plus an explicit allowlist, and it also checks `marketingStatus === "opted_in"` and `is_minor === false` before it accepts an `upserted` event. A deliberate side effect: until the consent question is settled, existing learners in `unknown` state stop being newly subscribed, so the Mailchimp count check will show intentional drift. That is a decision for Fonz, not a surprise to find after deploy.

Inbound sync (a CRM or Mailchimp telling us about an unsubscribe) is a webhook route that writes `contact.unsubscribed` into Supabase. Supabase stays the source of truth: destinations can only lower consent, never raise it, and they never edit core contact fields.

## 4. How registrations and enrollments write contacts

**Recommendation: application code through one function, not database triggers.**

The function is `recordContact(input)` in `src/lib/contacts/`, and it calls a single Postgres function (`upsert_contact`) over RPC. That function upserts the `contacts` row, inserts the `contact_sources` row, applies the dedupe and consent rules, and inserts the outbox event, all in one transaction. A contact can never exist without its source, and a consent change can never be written without its sync event.

Triggers on `students`, `event_registrations` and `application_submissions` would give completeness for free, but they fit this system badly. There are five separate `students` writers and each already makes its own decisions. A trigger sees a row, not the context we need: which brand the person was on, whether a consent checkbox was ticked, whether this is a minor's guardian, whether it is a test run. We would end up passing that through session variables or reconstructing it, which is fragile and invisible to anyone reading the action code. Triggers also fire inside the seat-locking transaction of `register_event_attendees`, where a bug in contact logic could block a registration. App code keeps writes visible and testable, and failures stay out of the critical path.

Call sites follow the pattern the repo already uses for `enqueueContactSync`: after the primary write succeeds, inside `after()` where Next allows it, and never allowed to fail the user's action. A failed contact write is logged and healed by reconciliation.

To keep the "forgot to call it" risk honest, the nightly Sentinel check changes from "Supabase count vs Mailchimp count" to a reconcile: every `students.email`, `event_registrations.parent_email`, `application_submissions.email` and `allowed_signup_emails.email` in a brand's programs must have a `contacts` row, and the rows missing are reported and one-click fixable. That is cheap insurance and replaces most of the reason to want triggers.

Mapping by source:

| Writer | Contact role | Brand from | Consent |
| --- | --- | --- | --- |
| Signup and magic-link callback (`auth/callback/route.ts`, `session.ts`) | `learner` | the program joined | `unknown` unless a checkbox is added |
| Admin adds a student (`actions-students.ts`) | `learner` | the admin's program | `unknown`; an admin cannot grant consent |
| Event registration (`events/[slug]/register`) | `registrant` (parent, never the child) | event's program | checkbox on the form, stored with its snapshot |
| Eventbrite claim and webhook | `registrant` | the landing page's program | Eventbrite's own marketing flag, if exposed |
| Application submit (`apply/[slug]/actions.ts`) | `applicant` | application's program | `unknown` |
| Allowlist and invites | `learner` (pending) | the track's program | `unknown` |
| Admin adds a volunteer or partner | `volunteer` or `partner` | admin's brand | `unknown`, or `opted_in` only with evidence |

Learner contacts get `student_id` set when an account exists. Enrollments (`student_tracks`) do not create contacts on their own; they add a program to `programSlugs` for the sync payload by joining at delivery time.

## 5. Backfill plan

Backfill is a one-time script, run with `node --env-file=.env.local` against PostgREST with the service key, the same pattern as `scripts/audit-data.mjs`. It is a dry run by default and prints counts per brand and source before it writes anything. It does not run until the schema is applied by someone with prod access, and I do not touch prod in this task.

Order matters. First, load `contact_suppressions` from the Mailchimp unsubscribed and cleaned export, so that nothing imported later can be re-added. Second, `students` (excluding `is_test`), mapping program to brand. Third, `event_registrations` parents. Fourth, `application_submissions`, `public_survey_responses` and `allowed_signup_emails`/`invites`. Fifth, any partner, volunteer or Hivebrite people files Fonz supplies. Each step writes `contact_sources` with `source_table` and `source_ref`, so the unique constraint makes the script safely re-runnable.

Backfilled contacts get `marketing_status = 'unknown'`, except people who are verifiably subscribed in Mailchimp today, who are `opted_in` with `marketing_basis = 'mailchimp_import'`. The backfill enqueues no sync events, because the destinations already have these people; it only records state. After the backfill, a verification query compares counts per brand against `students`, event registrants and the Mailchimp audience, and the difference list is the sign-off artifact.

Rollout is flagged: the new write path ships dark, runs in shadow beside `enqueueContactSync` for a week while the reconcile check reports mismatches, and only then does the old direct enqueue get removed and the adapters switch to the new event shape.

## 6. Privacy

### Minors

BGC serves minors, and the event flow already collects children's data. The rule, as decided 2026-12-15, is that a child is a marketing contact only with guardian consent. Event attendees stay in `event_attendees` and are not copied into `contacts`; the contact is the parent or guardian who registered, and that is the only address we market to. A `students` account that is a minor (date of birth under 18, or `is_minor` set by a master) sets `contacts.is_minor = true`, which every adapter treats as a hard no for marketing destinations. Transactional mail (login code, event confirmation) still works because it does not go through contacts.

Decided 2026-12-15: a contact under 18 may sync to a CRM or Mailchimp only with guardian consent (decision 2 below). The `contacts` row carries `guardian_consent` and `guardian_consent_at`, and `is_minor` still blocks every destination unless `guardian_consent` is true. Whether the under-13 threshold needs its own handling (COPPA) remains a legal question in the open questions. Event attendees (children) are still never contacts.

### What never syncs out

The adapter payload is an allowlist, not a denylist. `SyncContact` carries only: id, brand, email, first and last name, phone, roles, program slugs and marketing status. It never carries date of birth, age or grade, school, allergies, emergency contacts, race or ethnicity, gender, t-shirt size, any survey or application answers, submissions, reflections, attendance, grades, tutor messages, Zoom data, or recording links. It never carries a child's name or any attendee record. It never carries `is_minor` content beyond the boolean needed to block the sync, and the block means the contact is not sent at all. `zip` and `city_state` stay in Supabase for grant reporting unless a CRM adapter is explicitly approved to receive them; they are not in the default payload.

Adding a field to what syncs is a code change to the `SyncContact` type and a review item, not a configuration toggle.

### Deletion requests

A deletion request is handled by a master-only action. It soft-deletes the contact (`deleted_at`), writes `contact_suppressions` with the email hash, enqueues `contact.deleted` for every destination (adapters call their delete or archive endpoint; Mailchimp archives the member), and after destinations confirm, nulls the personal fields on the contact (email, names, phone, location) and keeps only the hash and a tombstone. Because the queue payload carries only an id, nothing personal lingers in queued events, and outbox rows for `done` events should be purged of payload after 30 days.

Deleting the contact does not delete the learner. A learner's account, progress and certificates fall under their own retention and the existing `students` deletion path (`actions-students.ts` calls `auth.admin.deleteUser`); a person asking for "everything" gets both actions, run by a master, logged to `admin_access_log`. Contacts store a nullable `student_id` with `on delete set null`, so deleting an account does not orphan or break the contact, and a contact deletion does not cascade into learner data. The partial-deletion cases (a parent who is also a learner, a request from a minor's guardian) are for the policy answer below.

Backups retain data until they roll off; the deletion policy should say so plainly.

### Audit

Master reads that cross brands, bulk exports and deletions write to `admin_access_log`, as PII reads already do.

## 7. Phasing

Phase 1 (Jan): schema, `recordContact` and `upsert_contact`, shadow write from the five `students` writers and event registration, the reconcile check. No destination changes. Phase 2 (Feb): backfill, extend the outbox, new event types, Mailchimp adapter on the new interface with consent and brand gates, unsubscribe webhook, dead-letter view. Phase 3 (Mar): the first CRM adapter, once one is chosen, plus volunteer and partner intake and the deletion action. The outbox work in #1423 is the foundation, so Phase 1 starts ahead of where the roadmap implies.

## Decisions (2026-12-15)

1. **Signing up is not marketing consent.** Every public sign-up and registration form carries an unticked checkbox, "Send me news and opportunities from <brand>", with the brand's own name and never the other brand's. Mailchimp no longer subscribes anyone on sign-up. A contact becomes `opted_in` only through `record_marketing_consent`, which stores the timestamp (`marketing_status_at`) and source (`marketing_basis`), plus a `consent_snapshot` with the wording in `contact_sources`. `enqueueContactSync` looks the contact up and queues nothing without an opt-in; the Mailchimp adapter refuses any payload without the consent stamp. Existing people stay `unknown` until they tick a box.
2. **Under 18 needs guardian consent.** The date of birth is asked only after the marketing box is ticked (except on forms that only take adults, such as a parent registering for an event) and is used only to decide age, never stored. Under 18 reveals a second checkbox, "I am a parent or guardian and agree...". With no guardian tick, the contact is not opted in and never syncs. An unknown age holds the opt-in back.
3. **Hivebrite members enter the BGC Mailchimp audience by importing opted-in members only.** See `docs/design/bgc-mailchimp-audience.md`. The import is not built yet.
4. **CAPTCHA on public forms uses Cloudflare Turnstile.** Separate task.

Questions 1 and 3 below are answered by these decisions and kept for history.

## Open questions for Fonz

1. **Answered 2026-12-15: no, a checkbox is required (see Decisions). Does signup count as marketing consent?** Today Mailchimp subscribes every learner in Catalyst, Beyond Code Centers and Forte at signup with no checkbox. Do we keep that (and call the basis "signup"), add a checkbox to signup and the event form, or default everyone to `unknown` and ask again? I recommend a checkbox on new flows and `unknown` for existing people not already subscribed. This changes what Mailchimp receives, so it is your call.
2. **Is email unique per brand, as proposed?** The alternative is one global person with per-brand consent. I recommend per brand for the reasons in 2.1, and I want you to confirm that a person in both orgs should be two contacts.
3. **Answered 2026-12-15: yes, with guardian consent only (see Decisions). Minors:** may any under-18 ever sync to any destination, such as a BGC alumna directory or a CRM record for case management? My default is no for everyone under 18. Also, who decides COPPA and guardian-consent handling, and is there legal review we can wait on?
4. **Which CRM is likely?** None is chosen, but HubSpot, Salesforce and Mailchimp-only imply different field mappings, and nonprofit Salesforce (NPSP) wants households and relationships, not flat contacts. Should the schema leave room for a household or guardian link (parent to child) now, or wait until a CRM is picked?
5. **Where do BGC's people live?** Is there a Hivebrite member export, and is the BGC member list ours to hold, or does BGC keep it? That decides whether backfill includes it and whether BGC contacts are ours at all for deletion purposes.
6. **Who owns volunteers and partners today, and where?** I found no table and no list in the repo. I need the source files, and I need to know whether either group is a BGC, BCC or shared audience.
7. **Is the contact-sync outbox migration applied to prod?** I could not verify from the repo. The extension in section 3 assumes it is. If it is not applied, I fold both changes into one migration.
8. **Retention:** how long do we keep contacts for people who never engage (event registrants from two years ago), and what does a deletion request promise in writing, including the backup window?
9. **Who may see contacts?** My proposal is brand admins see their brand and master sees both, with exports master-only. Should instructors or program leads ever see a contact list, or only learner rosters as today?
10. **Consent on behalf of staff:** can an admin mark someone `opted_in` when they collected consent offline (a sign-up sheet at a Home for Summer day)? I propose yes, but only with a free-text basis and an audit row.
