import { mailchimpAccepts, pushMailchimpContact } from "@/lib/mailchimp";
import type { Destination } from "./types";

// Add a destination (for example a CRM connector, #1426) by appending here.
// The outbox, retries and dead-letter handling need no other change.
export const DESTINATIONS: Destination[] = [
  {
    name: "mailchimp",
    accepts: (c) => mailchimpAccepts(c.programSlug),
    deliver: pushMailchimpContact,
  },
];
