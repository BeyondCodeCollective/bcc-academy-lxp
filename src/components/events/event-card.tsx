import Link from "next/link";
import { CalendarX, Prohibit, MapPin, VideoCamera, ListPlus, Ticket } from "@phosphor-icons/react/dist/ssr";
import type { EventCardData, EventSeat } from "./types";

// One event in the grid. The whole card is the link (stretched from the title),
// so the touch target is the card, and there are no nested interactive parts.
// Covers are often text-heavy banners: nothing is ever drawn over them.

export function EventDateBadge({ month, day, muted }: { month: string; day: string; muted?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`flex h-14 w-12 shrink-0 flex-col items-center justify-center rounded-lg leading-none ${
        muted ? "bg-paper-tint text-ink-soft" : "bg-[var(--events-ink,var(--ink))] text-white"
      }`}
    >
      <span className="font-mono text-micro tracking-widest uppercase">{month}</span>
      <span className="mt-1 font-display text-xl font-black">{day}</span>
    </div>
  );
}

export function EventCoverFallback({ label, bgc }: { label: string; bgc?: boolean }) {
  if (bgc) {
    // Branded stand-in for an event with no cover: orange with the checker edge and the logo.
    return (
      <div className="relative flex h-full w-full flex-col items-center justify-center gap-2 bg-primary">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/bgc-logo.svg" alt="" width={56} height={56} className="h-14 w-14 brightness-0" />
        <span className="font-mono text-xs font-semibold tracking-[0.3em] text-[var(--on-primary)] uppercase">[ {label} ]</span>
        <div className="absolute inset-x-0 bottom-0 h-3 bg-white" style={{ backgroundImage: "conic-gradient(#111 25%, transparent 0 50%, #111 0 75%, transparent 0)", backgroundSize: "24px 24px" }} aria-hidden="true" />
      </div>
    );
  }
  return (
    <div className="flex h-full w-full items-center justify-center bg-primary">
      <span className="font-mono text-sm font-semibold tracking-[0.3em] text-[var(--on-primary,#fff)] uppercase">[ {label} ]</span>
    </div>
  );
}

export function SeatState({ seat, className = "" }: { seat: EventSeat; className?: string }) {
  if (seat.kind === "none") return null;
  const base = `inline-flex items-center gap-1.5 text-sm font-medium ${className}`;
  if (seat.kind === "left") {
    return (
      <span className={`${base} text-ink`}>
        <Ticket size={16} weight="bold" aria-hidden="true" />
        {seat.n} {seat.n === 1 ? "spot" : "spots"} left
      </span>
    );
  }
  if (seat.kind === "waitlist") {
    return (
      <span className={`${base} text-ink`}>
        <ListPlus size={16} weight="bold" aria-hidden="true" />
        Full, waitlist open
      </span>
    );
  }
  return (
    <span className={`${base} text-ink-soft`}>
      <Prohibit size={16} weight="bold" aria-hidden="true" />
      Full
    </span>
  );
}

export function Chip({ children }: { children: React.ReactNode }) {
  return <li className="rounded-full bg-paper-tint in-data-[events-skin=bgc]:bg-[var(--events-cream)] px-2.5 py-1 text-xs leading-none font-medium text-ink">{children}</li>;
}

export function EventCard({ e, orgLabel, bgc }: { e: EventCardData; orgLabel: string; bgc?: boolean }) {
  const chips = [...(e.ageLabel ? [e.ageLabel] : []), ...e.categories, ...(e.formatLabel ? [e.formatLabel] : [])];
  const shown = chips.slice(0, 4);
  const extra = chips.length - shown.length;
  const WhereIcon = e.formatLabel === "Virtual" ? VideoCamera : MapPin;
  return (
    <li
      data-events-card
      className={`group relative flex flex-col overflow-hidden bg-white transition-all focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--primary)] ${
        bgc
          ? "rounded-[20px] hover:-translate-y-0.5 hover:shadow-[0_0_0_2px_#111] motion-reduce:hover:translate-y-0"
          : "rounded-2xl shadow-[0_1px_2px_rgb(0_0_0/0.06),0_0_0_1px_rgb(0_0_0/0.04)] hover:shadow-[0_6px_20px_rgb(0_0_0/0.10),0_0_0_1px_rgb(0_0_0/0.06)]"
      }`}
    >
      <div data-events-cover className={`relative overflow-hidden bg-paper-tint ${bgc ? "aspect-[2/1]" : "aspect-[16/9]"} ${e.canceled ? "opacity-60 grayscale" : ""}`}>
        {e.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={e.coverUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <EventCoverFallback label={orgLabel} bgc={bgc} />
        )}
      </div>
      {e.canceled && (
        <p className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--events-ink,var(--ink))] px-3 py-1.5 text-xs font-bold text-white">
          <CalendarX size={16} weight="bold" aria-hidden="true" />
          Canceled
        </p>
      )}
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-start gap-3">
          <EventDateBadge month={e.month} day={e.day} muted={e.canceled || e.past} />
          <h2 className={`line-clamp-2 min-w-0 pt-0.5 font-display leading-snug text-ink ${bgc ? "text-xl font-bold" : "text-lg font-bold"}`}>
            <Link href={e.href} className="outline-none after:absolute after:inset-0 after:content-['']">
              {e.canceled && <span className="sr-only">Canceled: </span>}
              {e.title}
            </Link>
          </h2>
        </div>
        <div className="space-y-1 text-sm text-ink-soft">
          <p>{e.when}</p>
          {e.where && (
            <p className="flex items-start gap-1.5">
              <WhereIcon size={16} weight="bold" className="mt-0.5 shrink-0" aria-hidden="true" />
              <span className="line-clamp-2">{e.where}</span>
            </p>
          )}
        </div>
        {shown.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Event details">
            {shown.map((c) => (
              <Chip key={c}>{c}</Chip>
            ))}
            {extra > 0 && <Chip>+{extra}</Chip>}
          </ul>
        )}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-2">
          {e.organizer ? <p className="min-w-0 truncate text-xs text-ink-faint">{e.organizer}</p> : <span />}
          {!e.canceled && !e.past && <SeatState seat={e.seat} />}
        </div>
      </div>
    </li>
  );
}
