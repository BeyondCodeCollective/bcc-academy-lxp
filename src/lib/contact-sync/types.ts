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
