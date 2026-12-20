import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import type { EventCardData } from "@/components/events/types";

// One live session on the public Learn page: the card from the old wearebcc.org Learn page.
// Photo, black date block, mono format line, display title, blurb and one ink button.
export function LearnLiveCard({ e }: { e: EventCardData }) {
  const dateTbc = e.weekday === null;
  const cta = e.ctaLabel ?? (e.seat.kind === "waitlist" ? "Join the waitlist" : "Save my free seat");
  return (
    <li data-learn-card>
      {e.coverUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img data-learn-photo src={e.coverUrl} alt="" loading="lazy" />
      )}
      <p data-learn-date className="font-display" aria-hidden={dateTbc ? undefined : true}>
        <span className="font-mono">{dateTbc ? "Date" : e.month}</span>
        <b>{dateTbc ? "TBA" : e.day}</b>
        <span className="font-mono">{dateTbc ? "Soon" : e.weekday}</span>
      </p>
      <div data-learn-card-text>
        <p className="font-mono" data-learn-when>{e.when}</p>
        <h3 className="font-display" data-learn-card-title>
          <Link href={e.href}>{e.canceled && <span className="sr-only">Canceled: </span>}{e.title}</Link>
        </h3>
        {e.blurb && <p data-learn-blurb>{e.blurb}</p>}
      </div>
      {!e.canceled && (
        <Link href={e.href} data-bcc-cta data-learn-card-cta className="inline-flex items-center justify-center gap-2" tabIndex={-1} aria-hidden="true">
          {cta}
          <ArrowRight size={16} weight="bold" aria-hidden="true" />
        </Link>
      )}
    </li>
  );
}
