# Public events feed (brand-wide)

Read by wearebcc.org and wearebgc.org. Code: `src/app/api/public/events/route.ts`, `src/lib/events-directory.ts`, `src/lib/public-feed-cors.ts`, `src/lib/programs/brand.ts`.

```
GET {LXP_BASE}/api/public/events?brand=bcc|bgc&when=upcoming|next7|next30|past|all&limit=&offset=&q=&category=&format=
```

`LXP_BASE` is `https://bccacademy.io` until a brand's learn host is live, then `https://learn.wearebcc.org` or `https://learn.wearebgc.org`.

**Scope.** `brand` returns events from every program whose `programs.org` equals the brand. `program=<slug>` returns one program (and must belong to the brand when both are given). On a brand host the brand comes from the host, so both params may be omitted; a `brand` that disagrees with the host is a 404. The apex needs `brand` or `program` (400 otherwise). Unknown brand is 400, unknown program 404.

**Past events.** `when=past` returns only past events; `when=all` returns upcoming and past together, newest first.

**Register host.** `register_url` uses `BGC_LEARN_BASE` / `BCC_LEARN_BASE` when set. BGC defaults to `https://bccacademy.io` (BGC-branded event and register pages already render there) until `learn.wearebgc.org` resolves; then set `BGC_LEARN_BASE=https://learn.wearebgc.org`, no code change.

**Items:** `slug, program, title, description, starts_at, ends_at, timezone, location, format, categories, age_min, age_max, cover_image_url, organizer_name, seats_left, register_url, date_only, cta_label, cta_url`. `cta_url` is an outside address when the event has its own button (then `cta_label` is its text, default "Learn more"); both are null otherwise, and the button should open `cta_url` instead of `register_url`. `date_only` is true when the event starts at 12:00 AM in its timezone and runs a day or more: show a date range ("Jan 1 to Feb 1", "Week of Jan 18") and no time. `program` is the program slug. `register_url` is always absolute on the brand's register host (see above), for example `https://bccacademy.io/events/<slug>/register`, even when the feed is read from the apex. A program with no `org` tag falls back to the request's own origin. Response: `{ events, limit, offset, has_more }`.

**CORS.** `Access-Control-Allow-Origin` is echoed only for `https://www.wearebcc.org`, `https://wearebcc.org`, `https://www.wearebgc.org`, `https://wearebgc.org`, and `http://localhost:*` outside production. Other origins get no allow header. GET and OPTIONS only, `Vary: Origin`.

**Caching.** `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`. Rate limit 60 requests a minute per IP.

**Sign in.** Link to `https://learn.<brand host>/login`.

## Registration

`register_url` opens the public form at `/events/<slug>/register` (no account needed). Submitting writes `event_registrations` and `event_attendees` with the event's own `program_id`, then sends the confirmation email (or the waitlist email when the event is full).

## Waitlist ("Join the waitlist", no date yet)

The model already supports it, except for the date. An event with `status = open`, `capacity = 0` and `waitlist_enabled = true` puts every registrant on the waitlist and sends the waitlist email. `starts_at` is NOT NULL, so a placeholder date is needed. Migration `20261211000000_events_date_tbc.sql` adds `events.date_tbc boolean` (written, not applied). Until the feed and pages read that column (a follow-up after the migration is applied), keep such an event dated far enough out that it is not mistaken for a real date, or leave it off the feed.
