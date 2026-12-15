# Contact sync queue

Signups, admin adds, surveys and applications no longer call Mailchimp inline. They call `enqueueContactSync` (`src/lib/contact-sync`), which writes one row per contact and destination to `contact_sync_outbox`. The cron `/api/cron/contact-sync` (every 5 minutes, `CRON_SECRET` bearer) delivers due rows.

Delivery rules. A transient failure (network, 429, 5xx) is retried with backoff of 2, 4, 8 minutes and so on, capped at 6 hours, and goes to `dead` after 6 attempts. A permanent failure (other 4xx) goes to `dead` at once. Enqueueing the same contact again merges the name into the row and re-arms a `done` or `dead` one, so the welcome-email name backfill still works. Find stuck contacts with `select * from contact_sync_outbox where status = 'dead'`.

Program rules stay in the adapter: Mailchimp takes Catalyst, Beyond Code Centers and Forte, never BGC. If the table is missing or the database errors, enqueue delivers inline, so applying the migration before or after the code is safe.

Adding a destination (for example the CRM connector): write an adapter that returns a `DeliveryResult`, and append it to `DESTINATIONS` in `src/lib/contact-sync/destinations.ts`. The table is service role only (RLS on, no policies).

Consent gate (2026-12-15): signing up is not marketing consent. `enqueueContactSync` queues a contact only when its `contacts` row is `opted_in` (and has `guardian_consent` when `is_minor`); a missing row, missing table or any error means no consent and nothing is queued. Queued payloads carry `consent: true`, and the Mailchimp adapter skips any payload without it, so rows queued before the gate never deliver. Consent is recorded by `captureMarketingConsent` (`src/lib/marketing-consent.ts`) from a form with an unticked checkbox.
