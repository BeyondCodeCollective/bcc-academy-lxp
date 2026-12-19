import { archiveMailchimpContact, mailchimpAccepts, pushMailchimpContact, unsubscribeMailchimpContact } from "@/lib/mailchimp";
import type { Destination, EventDestination } from "./types";

// Add a destination (for example a CRM connector, #1426) by appending here.
// The outbox, retries and dead-letter handling need no other change.
export const DESTINATIONS: Destination[] = [
  {
    name: "mailchimp",
    accepts: (c) => mailchimpAccepts(c.programSlug),
    deliver: pushMailchimpContact,
  },
];

// Destinations for the event queue. Mailchimp takes opted-in adults of its
// programs; an unsubscribe or erasure goes to anyone of its programs, because the
// person may have been subscribed before consent was recorded.
export const EVENT_DESTINATIONS: EventDestination[] = [
  {
    name: "mailchimp",
    accepts: (e) => e.contact.programSlugs.some(mailchimpAccepts),
    deliver: async (e) => {
      if (e.type === "contact.unsubscribed") return unsubscribeMailchimpContact(e.contact.email);
      if (e.type === "contact.deleted") return archiveMailchimpContact(e.contact.email);
      // Adapters refuse an upsert without the opt-in, whatever the worker decided.
      if (e.contact.marketingStatus !== "opted_in") return { status: "skipped" };
      return pushMailchimpContact({
        email: e.contact.email,
        firstName: e.contact.firstName,
        lastName: e.contact.lastName,
        programSlug: e.contact.programSlugs.find(mailchimpAccepts) ?? "",
        consent: true,
      });
    },
  },
];
