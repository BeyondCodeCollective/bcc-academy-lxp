# Event workflow, as built (for the 12/2 SOP review)

How event creation and registration work in the LXP today, step by step, so Jeannette's draft SOP can be checked against it line by line. Written 2026-11-18 from the code; verify against prod before quoting numbers.

## 1. Create the event

Admin → Events → New event (`/dashboard/admin/events/new`). Fields:

- Program, Title, Public link (the slug in the URL), Description
- Date, Timezone, Start time, End time
- Location (street address, or blank for online) and Join link (online events)
- Capacity (attendees; blank means unlimited) and Attendees per registration (how many kids one parent can register)
- Waitlist when full (checkbox) and Show remaining seats on the public page (checkbox)
- Registration questions: names, email and date of birth are always asked. Each of these can be switched off: parent cell phone, city/state, zip, grade, school name, school type, gender, race/ethnicity, T-shirt size, coding experience, emergency contact, food allergies.
- Status: Draft (hidden), Open for registration, or Closed (visible, no registration)

The seat-offer window defaults to 48 hours (`offer_window_hours`).

## 2. Publish and share

Set status to Open. The event appears on the public listing at `bccacademy.io/events` (open events only, soonest first, live seat counts) and has its own page at `/events/<slug>`. That listing is the page the website's Events link will point to once Hivebrite is retired.

## 3. Registration (parent side)

The parent registers at `/events/<slug>/register`. Capacity counts attendees, not registrations. A family that doesn't fully fit is waitlisted together rather than split.

- Seat available: confirmed, and the parent gets a registration email with a ticket code per attendee.
- Full with waitlist on: waitlisted, and the parent gets a waitlist email.
- Full with waitlist off: registration refused.

If the family already has learner accounts, their history is linked at registration.

## 4. Waitlist (automatic)

When someone cancels through their cancel link, the freed seat is offered to the next waitlisted family right away, by email with a confirm link. They have the offer window (48h default) to confirm. An hourly job (:15 past) expires unclaimed offers and offers the seat to the next family. Staff don't need to do anything.

## 5. Before and after the event (automatic)

A daily job at 14:00 UTC (mid-morning US) sends day-before reminders and post-event survey invites.

## 6. Day of

Event page → Check-in (`/dashboard/admin/events/<id>/check-in`): a phone-friendly door roster of seated attendees only (confirmed or attended), one tap to mark attended, with parent contact and allergies shown. There's also a QR page and Export CSV (every field).

## 7. Importing Hivebrite registrations

Event page → Import: takes a Hivebrite export (or the LXP's own roster CSV) for an existing event. Each parent email becomes one registration with one attendee per row. Imports never send emails.

## Questions to settle on 12/2

- Who creates events, and do they need admin access to the program?
- Who owns the Hivebrite sunset decision? (Lindsay; Fonz isn't the decider.)
- Is the 48-hour offer window right for families, or should the SOP set it per event?
- Does the SOP's question list match the optional questions above?
