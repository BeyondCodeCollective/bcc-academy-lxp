import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import type { PublicEvent } from "@/lib/events-directory";

// Compact "next sessions" strip above the catalog, so /library covers live and on demand in one page.
function when(e: PublicEvent) {
  const d = new Date(e.starts_at);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: e.timezone, ...o }).format(d);
  const format = e.format === "virtual" ? "Online" : e.format === "in_person" ? "In person" : null;
  return {
    month: f({ month: "short" }),
    day: f({ day: "numeric" }),
    text: [f({ weekday: "short" }), f({ hour: "numeric", minute: "2-digit", timeZoneName: "short" }), format].filter(Boolean).join(" · "),
  };
}

export function LiveStrip({ sessions }: { sessions: PublicEvent[] }) {
  return (
    <section aria-label="Coming up" data-library-live className="mt-8 border border-ink">
      <div className="flex items-center justify-between gap-4 border-b border-ink px-4 py-2 sm:px-5">
        <h2 className="m-0 flex items-center gap-2 font-mono text-[0.8125rem] font-bold uppercase tracking-[0.1em]">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--primary)]" />
          Coming up
        </h2>
        <Link href="/events" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline decoration-black/30 underline-offset-4 hover:text-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]">
          Every session
          <ArrowRight size={16} weight="bold" aria-hidden="true" />
        </Link>
      </div>
      {sessions.length === 0 ? (
        <p className="m-0 px-4 py-4 text-sm text-ink-faint sm:px-5">Nothing on the calendar yet. New dates appear here as soon as they are set.</p>
      ) : (
        <ul className="m-0 grid list-none gap-0 p-0 md:grid-cols-2">
          {sessions.map((e, i) => {
            const w = when(e);
            return (
              <li key={e.slug} className={`flex items-center gap-4 p-4 sm:px-5 ${i > 0 ? "border-t border-[var(--rule)] md:border-l md:border-t-0" : ""}`}>
                <span aria-hidden="true" className="flex h-14 w-14 flex-none flex-col items-center justify-center bg-[var(--primary)] leading-none text-white">
                  <span className="font-mono text-[0.75rem] uppercase tracking-[0.1em]">{w.month}</span>
                  <span className="text-2xl font-bold">{w.day}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-lg font-semibold leading-tight text-ink">{e.title}</span>
                  <span className="block font-mono text-[0.8125rem] text-ink-faint">{w.text}</span>
                </span>
                <a href={e.register_url} className="inline-flex min-h-11 flex-none items-center gap-1 border border-ink px-3 text-sm font-semibold hover:bg-ink hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]">
                  Save my seat
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
