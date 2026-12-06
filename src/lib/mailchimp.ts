import { createHash } from "crypto";
import type { ContactPayload, DeliveryResult } from "@/lib/contact-sync/types";

// Mailchimp destination adapter for the contact sync queue (src/lib/contact-sync).
// Env-gated at module level and never throws: it reports a DeliveryResult so the
// worker can retry. Callers enqueue; they do not call this directly.
const API_KEY = process.env.MAILCHIMP_API_KEY;
const AUDIENCE_ID = process.env.MAILCHIMP_AUDIENCE_ID;

// Only these programs feed the newsletter. Catalyst (which aggregates ATG +
// Beyond Code Centers), the standalone Beyond Code Centers shell, and Forte
// (Upskill Bahamas). BGC is its own org — explicitly excluded — and marketing
// is not a real signup program.
const SYNCED_PROGRAMS = new Set(["catalyst", "beyond-code-centers", "forte"]);

export const mailchimpAccepts = (programSlug: string) => SYNCED_PROGRAMS.has(programSlug);

/**
 * Subscribe a contact to the Mailchimp newsletter audience.
 *
 * Idempotent: uses PUT /members/{md5(email)} with `status_if_new`, so delivering
 * again updates merge fields instead of erroring on a duplicate. That lets the
 * queue deliver at signup (no name yet) and again from the welcome email to
 * backfill the name.
 */
export async function pushMailchimpContact({
  email,
  firstName,
  lastName,
  programSlug,
}: ContactPayload): Promise<DeliveryResult> {
  if (!mailchimpAccepts(programSlug)) return { status: "skipped" };
  if (!API_KEY || !AUDIENCE_ID) {
    console.warn("[mailchimp] MAILCHIMP_API_KEY/AUDIENCE_ID not set, skipping");
    return { status: "skipped" };
  }

  // Datacenter is the suffix of the API key, e.g. "abc123-us21" gives "us21".
  const dc = API_KEY.split("-")[1];
  if (!dc) return { status: "fail", error: "API key missing datacenter suffix" };

  const normalized = email.trim().toLowerCase();
  const hash = createHash("md5").update(normalized).digest("hex");

  // Only send name merge fields we actually have, so an empty signup-time call
  // doesn't blank out a name a later call set.
  const mergeFields: Record<string, string> = {};
  if (firstName) mergeFields.FNAME = firstName;
  if (lastName) mergeFields.LNAME = lastName;

  try {
    const res = await fetch(
      `https://${dc}.api.mailchimp.com/3.0/lists/${AUDIENCE_ID}/members/${hash}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email_address: normalized,
          status_if_new: "subscribed",
          ...(Object.keys(mergeFields).length ? { merge_fields: mergeFields } : {}),
        }),
      }
    );
    if (res.ok) return { status: "ok" };
    const error = `${res.status}: ${(await res.text()).slice(0, 300)}`;
    return res.status === 429 || res.status >= 500
      ? { status: "retry", error }
      : { status: "fail", error };
  } catch (err) {
    return { status: "retry", error: err instanceof Error ? err.message : String(err) };
  }
}
