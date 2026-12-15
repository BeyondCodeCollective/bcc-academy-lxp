# BGC Mailchimp audience

Status: proposal, for review. Decisions of 2026-12-15 are recorded in the Decisions section before the open questions. Goal: #1427 (BGC audience joins the hub). Nothing here is applied, no code ships with this document, and no Mailchimp account, list or contact is touched by writing it.

## Summary

BGC leaves Hivebrite in March 2027. Today `src/lib/mailchimp.ts` leaves BGC out on purpose, so BGC people have no newsletter home in the LXP. I propose a separate BGC audience in Mailchimp, fed by the contact sync queue from #1423, with a one-time import from the Hivebrite member export and an ongoing feed from LXP signups and event registrations. This plan sits underneath the contacts hub design in PR #1586 (`docs/design/contacts-hub.md`) and does not redefine its contacts table, consent states or minors rule. It only says what is specific to BGC and Mailchimp, and where the two documents depend on each other.

The decisions I am asking you to approve: BGC gets its own audience, not tags inside the BCC one; people under 18 sync only with guardian consent (decided 2026-12-15); and Hivebrite members are imported only with a documented basis for emailing them, which probably means a re-permission step (section 5). The open questions are batched at the end.

## 1. What exists

The sync queue is `contact_sync_outbox` plus `src/lib/contact-sync/`. A `Destination` has a name, an `accepts` gate and a `deliver` function, and the Mailchimp destination is registered in `destinations.ts`. Its payload is `{ email, firstName, lastName, programSlug }`. `mailchimpAccepts` allows `catalyst`, `beyond-code-centers` and `forte` and rejects everything else, so a `bgc` signup is skipped today.

The Mailchimp adapter reads one `MAILCHIMP_API_KEY` and one `MAILCHIMP_AUDIENCE_ID`, so it can only talk to one audience. It upserts with `PUT /members/{md5(email)}` and `status_if_new: "subscribed"`, writes only FNAME and LNAME, and sets no tags. Retries, backoff and the dead status are handled by the queue, not the adapter.

BGC people already exist in the LXP in three shapes. Learners who sign up on `learn.wearebgc.org` land in `students` with a BGC program. Event registrants are parents or guardians in `event_registrations`, with their children in `event_attendees`. Thirty-eight BGC events were imported from Hivebrite as event pages (#1579), but that import covers events and not people. I have not seen a Hivebrite member export, so everything about that file below is an assumption to confirm.

PR #1586 proposes a `contacts` table unique on `(brand, email)`, per-contact consent states (`unknown`, `opted_in`, `unsubscribed`, `suppressed`), an `is_minor` flag that blocks every marketing destination, a `contact_suppressions` hash table, and a widened `Destination` interface with `contact.upserted`, `contact.unsubscribed` and `contact.deleted` events. This plan assumes those land. Section 6 explains how to ship BGC before they do.

## 2. Audience, tags or segments

Use two audiences, one per brand, and use tags and segments inside the BGC audience.

An audience is Mailchimp's unit of consent, unsubscribe and sender identity. An unsubscribe applies to the audience, the footer carries the audience's postal address and permission reminder, and the "from" name defaults at that level. BGC and BCC are different organizations with different senders, so a BGC member must be able to unsubscribe without leaving BCC, and the reverse. That matches the per-brand uniqueness already proposed in the hub design. Putting both brands in one audience and separating them with tags would make a single click on "unsubscribe" remove someone from both, and one wrong segment on a send would mail the wrong organization's people.

Mailchimp bills by contacts and counts the same email in two audiences twice. For the small overlap between BGC and BCC that cost is negligible next to the consent clarity, and I recommend we accept it.

Inside the BGC audience, tags carry what a person did and segments carry who a given send should reach. I would keep the tag set small and controlled by the code, not typed by hand in the Mailchimp UI:

- Source tags: `src:lxp-signup`, `src:event`, `src:hivebrite`. A person can carry more than one.
- Role tags: `role:learner`, `role:parent`, `role:alumni`.
- Program tags: `prog:<slug>` for each BGC program the person has joined, so a send can target one program.

Segments are built in Mailchimp from those tags (for example "parents who registered for any event in the last 12 months") and are not stored by us. I would avoid Mailchimp "groups" because they are chosen by subscribers on forms and add a second place for the same facts. The LXP stays the source of truth for tags and rewrites them on sync, so a tag a staff member adds by hand in Mailchimp is theirs and ours never removes it. We only add and remove tags with the `src:`, `role:` and `prog:` prefixes.

## 3. Sources

There are four, in order of how clean the consent is.

**LXP signups.** Learners who create an account on a BGC program. They are contacts with `role:learner`. Signup alone is not clearly marketing consent (question 1 in the hub design applies here as well), so I propose a visible newsletter checkbox on the BGC signup, unticked, and syncing only when it is ticked.

**Event registrations.** The parent or guardian who registers is the contact, with `role:parent` and `src:event`. A checkbox on the registration form is the consent. Children are never contacts: `event_attendees` is not read by the sync at all, which keeps date of birth, school, allergies and emergency contacts out of Mailchimp by construction.

**Hivebrite member export.** The big one-time source, covered in section 5. Consent is the hard part.

**Admin adds.** A staff member adds an alumna or partner they met in person. This syncs only when the admin records a free-text basis, as proposed in the hub design.

## 4. Consent and minors

Decided 2026-12-15: under-18 people become marketing contacts only with guardian consent recorded; the hub design's rule is updated to match. For BGC this needs three concrete checks, because the population skews young.

First, a learner whose `students.date_of_birth` shows under 18, or who is flagged `is_minor` by a master, is excluded at the adapter gate. Second, a learner with no date of birth on a BGC program is treated as possibly a minor and held back until age is known, not synced by default. This costs us some adult learners who left the field blank, which is the safe direction to fail. Third, the Hivebrite file is screened the same way (section 5), and anything with no usable age signal goes to a quarantine list for review instead of the audience.

Mailchimp's own states map onto ours. `subscribed` means `opted_in`. `unsubscribed` and `cleaned` map to `unsubscribed` and `suppressed`, and a webhook from the BGC audience writes those back so an unsubscribe in Mailchimp wins over anything the LXP later sends. The sync never moves a contact up: a person who unsubscribed is only re-added by an explicit new opt-in, never by an import or a re-run.

## 5. The one-time Hivebrite import

Everything in this section is a plan to review, and nothing runs until you approve the open questions on the export and consent.

**Get the file.** Ask Hivebrite (or the BGC admin who owns the account) for the member export as CSV before access ends, with the fields below if they exist: email, first and last name, city and state or zip, date of birth or age bracket, member type or role, join date, and each member's email notification or newsletter preference. Store it outside the repo, in the same private place as other PII exports, and delete the working copy after the import is verified.

**Screen it.** A dry-run script, in the pattern of `scripts/audit-data.mjs` (`node --env-file=.env.local`, read-only by default), loads the CSV and reports counts without writing anything. It lowercases and trims emails, drops invalid and role addresses (`info@`, `noreply@`), drops anyone under 18 or with a birth date that implies it, sets aside anyone with no age signal if the file mixes members and youth participants, and removes anyone already unsubscribed or cleaned in either Mailchimp audience. It then prints counts per bucket for your sign-off: importable, minor, unknown age, invalid, suppressed, duplicate.

**Dedupe.** The key is the lowercase trimmed email, the same rule as the hub design, with no Gmail-dot or plus-tag cleverness. Within the file, duplicates collapse to the most recently active row. Against the LXP, a Hivebrite email that matches a BGC `students` or `event_registrations` row gains `src:hivebrite` as an extra tag instead of becoming a second contact. Against Mailchimp, the `PUT` by email hash makes the import idempotent, so a re-run updates and never duplicates. A Hivebrite email that also exists in the BCC audience is left there and added to BGC separately, since those are two relationships.

**Consent basis.** Decided 2026-12-15: import opted-in members only (option 1, filter in Decisions above). The text below is the original analysis. Members consented to Hivebrite's community notices under BGC's terms, which is not obviously the same as consenting to a BGC newsletter from a different tool. There are three honest options:

1. Import only members whose Hivebrite record shows an opted-in newsletter or notification preference, as `subscribed`, with the basis recorded as `hivebrite_import`.
2. Import everyone screened as importable with status `pending`, so Mailchimp sends one confirmation email and only confirmers become subscribers. This is the cleanest basis and the one I recommend if you cannot confirm the export carries a usable opt-in flag. It sends mail, so you must approve the wording and send date, and I would not run it without you.
3. Skip the import and announce the new list through the channels BGC already owns, letting people sign up. Safest, and smallest list.

I recommend option 1 where the flag exists and option 2 for the rest, because a re-permission email asked once, in the weeks before the cutover, costs far less than a complaint rate that damages BGC's sending reputation.

**Verify and record.** After the import, a verification query compares audience count by status against the dry-run buckets, and the difference list is the sign-off. Each imported person gets `contact_sources` rows with `source_type = 'hivebrite_import'` and the export's file name and row number as `source_ref`, which makes a re-run safe and a later deletion request traceable.

## 6. Ongoing sync

The adapter work is small and independent of the full contacts hub, so BGC does not have to wait for it. Two paths, in order.

**Interim, on the existing queue (target: January).** Add `MAILCHIMP_AUDIENCE_ID_BGC` and teach the destination to pick the audience by program: `catalyst`, `beyond-code-centers` and `forte` keep the current audience, `bgc` (and any other BGC program) goes to the BGC one. `ContactPayload` gains optional `tags` and a `consent` flag; the adapter drops any contact without consent from the BGC audience, drops minors without guardian consent, and writes tags through `POST /lists/{id}/members/{hash}/tags` after the upsert. `status_if_new` becomes `subscribed` only when consent is recorded, and the BGC adapter never defaults to it. Because the queue is already one row per contact and destination, I would register BGC as a second destination (`mailchimp-bgc`) instead of overloading the first, so retries and dead letters are tracked per audience. The Sentinel `contact-count` check gets a BGC variant. Whether the same Mailchimp account and API key can serve both audiences is a question for you; I assume yes.

**Target, on the hub (February and later).** When #1586's phases land, the adapter reads `SyncContact` for brand `bgc`, accepts it only when `marketingStatus` is `opted_in` and the contact is not a minor, and handles `contact.unsubscribed` and `contact.deleted`. The interim destination becomes a brand rule in the same adapter and its `contact_key` rows migrate to contact ids. Nothing in the interim design conflicts with that, which is why I keep the interim small.

**Unsubscribes and bounces** come back through a Mailchimp webhook to a route that verifies a shared secret, writes the status change, and never lets a later upsert override it. Until the hub's `contact.unsubscribed` exists, the interim route writes to `contact_suppressions` once that table exists, and before then to a small allow-nothing list the BGC adapter checks first. A dead unsubscribe event is a compliance failure and should page, per the hub design.

**What never goes to Mailchimp:** date of birth, age, school, grade, allergies, emergency contacts, race or ethnicity, survey and application answers, submissions, attendance and any child's name. Merge fields are the allowlist in the next section, and adding one is a reviewed code change.

## 7. Merge fields

The BGC audience needs only what a newsletter uses.

| Tag | Name | Source | Notes |
| --- | --- | --- | --- |
| FNAME | First name | account or registration | Already written today. |
| LNAME | Last name | account or registration | Already written today. |
| ROLE | Primary role | derived | `learner`, `parent`, `alumni`. The full set is tags. |
| SOURCE | First source | derived | `lxp`, `event`, `hivebrite`. Set once, never overwritten. |
| STATE | State | `students.state` or registration zip | Optional, for regional sends. |

I deliberately leave out phone, zip, city and program as merge fields. Program and source live as tags, which segment better and cannot leak into an email body by accident, and phone has no use in a newsletter. Merge fields in Mailchimp are audience-wide and awkward to delete, so adding a field later costs less than removing one now.

## 8. Timeline to March

Dates assume you approve the plan and answer the blocking questions by the date shown. Today is December 12, 2026. I do not know Hivebrite's exact end date, so every date works back from "end of March".

| Date | Milestone |
| --- | --- |
| Dec 18 | You answer questions 1 to 4 (consent, audience, minors, export owner). |
| Jan 8 | Hivebrite export requested from BGC, a sample row set in hand. |
| Jan 15 | BGC audience created in Mailchimp by you (sender, address, footer). Env var added in Vercel. |
| Jan 29 | Interim `mailchimp-bgc` destination shipped dark, behind a flag. Signup checkbox and event-form checkbox live on BGC pages. |
| Feb 5 | Dry-run script run on the real export. Bucket counts reviewed with you. |
| Feb 12 | Consent route chosen. If re-permission, copy and send date approved. |
| Feb 19 | Import run for the approved bucket, verified, quarantine list reviewed. |
| Feb 26 | Re-permission send, if chosen. Two-week window for confirmations opens. |
| Mar 5 | Ongoing sync turned on for new BGC signups and registrations. Unsubscribe webhook live. |
| Mar 12 | Window closes. Count reconciled against the dry-run buckets. |
| Mar 19 | Final fresh Hivebrite export, delta-imported through the same dedupe. |
| Mar 26 | Cutover check: Sentinel BGC count, dead-letter view empty, Hivebrite no longer the source. |
| Late Mar | Hivebrite access ends. |

The slack is in February. The two things that can move the dates are Hivebrite's export turnaround and legal sign-off on the consent route, and I would ask for both early.

## Decisions (2026-12-15)

1. **Signing up is not marketing consent.** BGC sign-up and event registration forms carry an unticked checkbox, "Send me news and opportunities from Black Girls Code". BGC contacts sync only when it is ticked. This is built (consent flag in the queue, checkbox on the forms); the BGC audience itself is still not wired.
2. **Under 18 needs guardian consent.** Under-18 BGC contacts may sync to Mailchimp or a CRM only with guardian consent recorded. This replaces the earlier "never sync anyone under 18" default. Unknown age is still held back.
3. **Hivebrite import filter: opted-in members only.** The one-time import takes only members whose Hivebrite record shows an opted-in newsletter or notification preference, and sets them `subscribed` with basis `hivebrite_import`. Specifically the dry-run filter keeps a row only when all of these hold: the newsletter or notification opt-in field is true, the email is valid and not a role address, and the member is 18 or older by date of birth or age bracket (an under-18 member needs guardian consent, which the export does not carry, so those rows go to the quarantine list). Members without an opt-in flag are not imported and not re-permissioned by email; they can join through the sign-up and event forms. Options 2 and 3 in section 5 are dropped. The import is not built now.
4. **CAPTCHA on public forms uses Cloudflare Turnstile.** Separate task.

## Open questions for Fonz

1. **Separate audience, confirmed?** I recommend a BGC audience separate from the BCC one, so unsubscribes never cross brands. The cost is that a person in both is counted twice for billing. Do you agree, and can you create it, since it needs your sender name, reply-to and BGC's postal address?
2. **Answered 2026-12-15: option 1, opted-in members only.** Hivebrite consent route. Option 1 (import only members with a recorded newsletter opt-in), option 2 (re-permission email to everyone importable, sent from Mailchimp as `pending`), or option 3 (no import, announce and let people join)? Option 2 sends email to real people, so I will not run it without your approval of the copy and date.
3. **Answered 2026-12-15: under 18 syncs only with guardian consent.** Minors. Is "never sync anyone under 18, and hold back unknown-age BGC learners" correct for BGC as well, or can a BGC program ever market to older teens with guardian consent? Who decides, and is there BGC legal review we should wait on?
4. **Who owns the Hivebrite export?** Does BGC hold the admin login, and is the member list BGC's to hand us for BCC-run Mailchimp, or does it need BGC's written approval first? Does Hivebrite's export include a newsletter preference and a birth date or age bracket? I have not seen the file.
5. **One Mailchimp account?** Can the BGC audience live in the same Mailchimp account and API key as the BCC one, or does BGC have its own account? Separate accounts change the env setup and the billing.
6. **Signup checkbox wording.** May I add an unticked newsletter checkbox to the BGC signup and event registration forms? Who approves the wording?
7. **Alumni.** Are BGC alumni in scope, and do they live only in Hivebrite? If so they have no LXP row and arrive only through the import, with `role:alumni`.
8. **Tags in Mailchimp.** Are you comfortable with code owning the `src:`, `role:` and `prog:` tag prefixes while staff keep free tags? Or should staff-built segments be the only thing in the UI?
9. **Does #1586 land first?** If you want to approve the contacts hub before any BGC code, the interim destination in section 6 waits, and the January dates move by about a month.
