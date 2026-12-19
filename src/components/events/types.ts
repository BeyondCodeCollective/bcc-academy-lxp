// View models for the events surfaces. Plain data only, so the same card and
// filter pieces can move to the wearebgc.org page that reads /api/public/events.

export type EventSeat =
  | { kind: "none" }
  | { kind: "left"; n: number }
  | { kind: "full" }
  | { kind: "waitlist" };

export type EventCardData = {
  key: string;
  href: string;
  title: string;
  coverUrl: string | null;
  month: string;
  day: string;
  /** Short weekday ('Tue'), or null when the date is not set. */
  weekday: string | null;
  /** One or two sentences for the BCC flyer card. */
  blurb: string | null;
  when: string;
  where: string | null;
  formatLabel: string | null;
  categories: string[];
  ageLabel: string | null;
  organizer: string | null;
  seat: EventSeat;
  /** Outside button label (e.g. "Express interest"); replaces "Save my free seat" on the card. */
  ctaLabel?: string | null;
  canceled: boolean;
  past: boolean;
};

/** Hivebrite exports mark a canceled event with a "Canceled" title prefix. */
export function isCanceledTitle(title: string): boolean {
  return /^\s*cancell?ed\b/i.test(title);
}

export function ageLabel(min: number | null, max: number | null): string | null {
  if (min != null && max != null) return `Ages ${min}-${max}`;
  if (min != null) return `Ages ${min}+`;
  if (max != null) return `Up to age ${max}`;
  return null;
}

export function isPastEvent(startsAt: string, endsAt: string | null): boolean {
  return new Date(endsAt ?? startsAt).getTime() < Date.now();
}
