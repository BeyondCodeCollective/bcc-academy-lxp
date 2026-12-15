"use client";

import { useId } from "react";
import { MARKETING_CONSENT_COPY } from "@/lib/marketing-consent-copy";
import type { Org } from "@/lib/programs/org";
import { isUnder18 } from "@/lib/contacts/age";

export type MarketingConsentValue = {
  consent: boolean;
  guardian: boolean;
  dateOfBirth: string;
};

export const EMPTY_MARKETING_CONSENT: MarketingConsentValue = { consent: false, guardian: false, dateOfBirth: "" };

/** What a server action should receive: consent only counts when the guardian rule is met. */
export function marketingPayload(v: MarketingConsentValue, source: string, adult = false) {
  return {
    consent: v.consent,
    guardian: v.consent && !adult && isUnder18(v.dateOfBirth) ? v.guardian : false,
    dateOfBirth: adult ? null : v.dateOfBirth || null,
    source,
  };
}

/**
 * Unticked marketing checkbox with brand-correct wording. Ticking it asks for a
 * date of birth (unless the form knows the person is an adult); under 18 then
 * shows the guardian checkbox. The date of birth only decides that, it is not stored.
 */
export function MarketingConsentFields({
  org,
  value,
  onChange,
  adult = false,
  dobFromForm = false,
  tone = "light",
}: {
  org: Org;
  value: MarketingConsentValue;
  onChange: (next: MarketingConsentValue) => void;
  /** The person is known to be 18 or older (for example a parent registering), so no age question. */
  adult?: boolean;
  /** The form already asks for the date of birth: pass it in `value.dateOfBirth` and skip the extra field. */
  dobFromForm?: boolean;
  tone?: "light" | "dark";
}) {
  const id = useId();
  const copy = MARKETING_CONSENT_COPY[org];
  const minor = value.consent && !adult && isUnder18(value.dateOfBirth);
  const text = tone === "dark" ? "text-white/80" : "text-ink";
  const muted = tone === "dark" ? "text-white/60" : "text-ink-muted";
  const box = "mt-0.5 h-5 w-5 shrink-0 accent-[var(--primary,#1D59FF)]";
  const field =
    tone === "dark"
      ? "border border-white/25 bg-white/5 px-3 py-2 text-sm text-white"
      : "border border-rule bg-white px-3 py-2 text-sm text-ink";

  return (
    <div className="space-y-3">
      <label htmlFor={`${id}-m`} className={`flex cursor-pointer items-start gap-3 text-sm ${text}`}>
        <input
          id={`${id}-m`}
          type="checkbox"
          checked={value.consent}
          onChange={(e) => onChange({ ...value, consent: e.target.checked, guardian: e.target.checked ? value.guardian : false })}
          className={box}
        />
        <span>{copy.label}</span>
      </label>

      {value.consent && !adult && !dobFromForm && (
        <div className="ml-8 space-y-1">
          <label htmlFor={`${id}-dob`} className={`block text-xs ${muted}`}>
            Date of birth, so we know if a parent or guardian needs to agree
          </label>
          <input
            id={`${id}-dob`}
            type="date"
            value={value.dateOfBirth}
            onChange={(e) => onChange({ ...value, dateOfBirth: e.target.value, guardian: false })}
            className={field}
          />
        </div>
      )}

      {minor && (
        <label htmlFor={`${id}-g`} className={`ml-8 flex cursor-pointer items-start gap-3 text-sm ${text}`}>
          <input
            id={`${id}-g`}
            type="checkbox"
            checked={value.guardian}
            onChange={(e) => onChange({ ...value, guardian: e.target.checked })}
            className={box}
          />
          <span>{copy.guardianLabel}</span>
        </label>
      )}
    </div>
  );
}
