import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import type { EventCardData } from "./types";

// The wearebcc.org events board, one flyer per event: crooked card in a brand
// color, photo, big condensed date, title, blurb, facts and one action. The
// whole card is the link (stretched from the title), like the other event cards.

const TONES = ["peach", "cobalt", "lemon", "forest"] as const;
const TILTS = [1.5, -1.5, 2, -2];

export function BccFlyerCard({ e, index }: { e: EventCardData; index: number }) {
  const tone = TONES[index % TONES.length];
  const tilt = e.past || e.canceled ? 0 : TILTS[index % TILTS.length];
  const dateTbc = e.weekday === null;
  const facts = [e.when, e.where].filter(Boolean) as string[];
  return (
    <li
      data-bcc-flyer
      data-tone={tone}
      data-muted={e.past || e.canceled ? "" : undefined}
      style={{ "--tilt": `${tilt}deg` } as React.CSSProperties}
    >
      <div data-bcc-flyer-photo>
        {e.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={e.coverUrl} alt="" loading="lazy" />
        ) : (
          <span className="font-mono">[ Beyond Code Collective ]</span>
        )}
      </div>
      <p data-bcc-flyer-date>
        <span className="font-mono">{dateTbc ? "Starts" : e.weekday}</span>
        <span className="font-display">{dateTbc ? "Soon" : `${e.month} ${e.day}`}</span>
      </p>
      <h2 className="font-display" data-bcc-flyer-title>
        <Link href={e.href} className="outline-none after:absolute after:inset-0 after:content-['']">
          {e.canceled && <span className="sr-only">Canceled: </span>}
          {e.title}
        </Link>
      </h2>
      {e.blurb && <p data-bcc-flyer-blurb>{e.blurb}</p>}
      <ul data-bcc-flyer-facts aria-label="Event details">
        {facts.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      {!e.past && !e.canceled && (
        <span data-bcc-flyer-cta className="font-mono">
          {e.ctaLabel ?? (e.seat.kind === "waitlist" ? "Join the waitlist" : "Save my free seat")}
          <ArrowRight size={16} weight="bold" aria-hidden="true" />
        </span>
      )}
    </li>
  );
}
