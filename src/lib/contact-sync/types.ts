export type ContactPayload = {
  email: string;
  firstName?: string;
  lastName?: string;
  programSlug: string;
  /** Set by enqueueContactSync only after the consent check passes. Adapters refuse any contact without it. */
  consent?: true;
};

// retry = transient (network, 429, 5xx); fail = permanent, goes straight to dead.
export type DeliveryResult =
  | { status: "ok" }
  | { status: "skipped" }
  | { status: "retry"; error: string }
  | { status: "fail"; error: string };

export type Destination = {
  name: string;
  accepts: (contact: ContactPayload) => boolean;
  deliver: (contact: ContactPayload) => Promise<DeliveryResult>;
};

// Event queue (design section 3). The queue carries an id and an event type; the
// worker loads the current contact at delivery, so no stale personal data sits in
// the outbox. The payload is an allowlist: nothing outside these fields leaves.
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
  | { type: "contact.deleted"; contact: SyncContact; emailHash: string };

export type EventDestination = {
  name: string;
  /** Cheap, pure gate. Brand and program rules live here, not in callers. */
  accepts: (event: SyncEvent) => boolean;
  /** Idempotent for the same event. Never throws: returns a result. */
  deliver: (event: SyncEvent) => Promise<DeliveryResult>;
};
