# Contact sync queue

Signups, admin adds, surveys and applications no longer call Mailchimp inline. They call `enqueueContactSync` (`src/lib/contact-sync`), which writes one row per contact and destination to `contact_sync_outbox`. The cron `/api/cron/contact-sync` (every 5 minutes, `CRON_SECRET` bearer) delivers due rows.

Delivery rules. A transient failure (network, 429, 5xx) is retried with backoff of 2, 4, 8 minutes and so on, capped at 6 hours, and goes to `dead` after 6 attempts. A permanent failure (other 4xx) goes to `dead` at once. Enqueueing the same contact again merges the name into the row and re-arms a `done` or `dead` one, so the welcome-email name backfill still works. Find stuck contacts with `select * from contact_sync_outbox where status = 'dead'`.

Program rules stay in the adapter: Mailchimp takes Catalyst, Beyond Code Centers and Forte, never BGC. If the table is missing or the database errors, enqueue delivers inline, so applying the migration before or after the code is safe.

Adding a destination (for example the CRM connector): write an adapter that returns a `DeliveryResult`, and append it to `DESTINATIONS` in `src/lib/contact-sync/destinations.ts`. The table is service role only (RLS on, no policies).

Consent gate (2026-12-15): signing up is not marketing consent. `enqueueContactSync` queues a contact only when its `contacts` row is `opted_in` (and has `guardian_consent` when `is_minor`); a missing row, missing table or any error means no consent and nothing is queued. Queued payloads carry `consent: true`, and the Mailchimp adapter skips any payload without it, so rows queued before the gate never deliver. Consent is recorded by `captureMarketingConsent` (`src/lib/marketing-consent.ts`) from a form with an unticked checkbox.

## Event queue v2 (#1422, dark by default)

Design section 3 of `docs/design/contacts-hub.md`, built beside the legacy queue and off unless `CONTACT_EVENT_QUEUE_ENABLED=1`. Migration `20261219000000_contact_sync_events.sql` adds `contact_id`, `event_type`, `idempotency_key`, `dead_at`, `delivered_at` and a `cancelled` status. Event rows are the ones with `contact_id` set. The legacy worker ignores them and the event worker ignores legacy rows, so both run on one table. Nothing is dropped.

`enqueueContactEvent(contactId, type)` queues `contact.upserted`, `contact.unsubscribed` or `contact.deleted` per destination. The row holds no personal data (an erasure holds only the email hash). The worker `drainContactEvents` loads the current contact, re-checks consent at delivery, and sends erasures, then unsubscribes, then upserts. Queuing an unsubscribe or erasure cancels pending upserts for that contact. A dead unsubscribe or erasure is logged as COMPLIANCE and counted in `deadCompliance` in the cron response. Destinations implement `EventDestination` (`accepts`, `deliver`) in `EVENT_DESTINATIONS`; Mailchimp handles all three events.

Producers today: opt-in (`captureMarketingConsent`) queues `contact.upserted`. Not built yet: the inbound unsubscribe webhook and the erasure action that queue the other two, the dead-letter view, and the Sentinel red row for dead unsubscribes.
