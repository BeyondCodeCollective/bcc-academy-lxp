import { formatEventWhen } from "@/lib/events";
import { DATE_TBC_LABEL, type LinkedEvent } from "@/lib/events-server";

/**
 * "Upcoming dates" on a landing page: one row per linked event, each pointing at
 * that event's own page. The landing page carries no date, time or register
 * button of its own. Renders nothing when there are no upcoming events.
 */
export function UpcomingDates({
  events,
  ink,
  accent,
  onAccent,
}: {
  events: LinkedEvent[];
  ink: string;
  accent: string;
  onAccent: string;
}) {
  if (events.length === 0) return null;
  return (
    <section id="dates" aria-labelledby="dates-heading" className="scroll-mt-8">
      <h2 id="dates-heading" className="text-micro font-semibold uppercase tracking-[0.14em]" style={{ color: `${ink}a6` }}>
        Upcoming dates
      </h2>
      <ul className="mt-3 divide-y" style={{ borderColor: `${ink}1f` }}>
        {events.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 py-4" style={{ borderTop: `1px solid ${ink}1f` }}>
            <div className="min-w-0 flex-1 basis-56">
              <p className="text-sm font-semibold leading-snug" style={{ color: ink }}>
                {e.dateTbc ? DATE_TBC_LABEL : formatEventWhen(e.starts_at, e.ends_at, e.timezone)}
              </p>
              <p className="mt-1 text-xs" style={{ color: `${ink}b3` }}>
                {e.title}
                {(e.location || e.join_url) && <> · {e.location ?? "Online"}</>}
              </p>
            </div>
            <a
              href={`/events/${e.slug}`}
              className="inline-flex h-10 items-center rounded-full px-5 text-sm font-semibold"
              style={{ background: accent, color: onAccent }}
            >
              Save a seat
              <span className="sr-only">: {e.title}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
