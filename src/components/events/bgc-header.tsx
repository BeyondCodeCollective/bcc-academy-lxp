import Link from "next/link";

// Black Girls Code chrome for the events pages: the white header with the
// orange logo and pill button, the five-color rule, as on wearebgc.org. Only
// rendered for the BGC skin, so every other brand keeps its own header.

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]";

export function BgcEventsHeader({ entry }: { entry: { signedIn: boolean } | null }) {
  return (
    <div data-events-chrome>
      <header className="bg-white">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:h-20 sm:px-6">
          <a href="https://www.wearebgc.org" className={`-ml-1 flex h-11 items-center gap-3 rounded-lg px-1 ${FOCUS}`} aria-label="Black Girls Code home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/bgc-logo.svg" alt="" width={44} height={44} className="h-11 w-11" />
            <span className="font-display text-lg leading-none font-black text-ink uppercase max-sm:hidden">Black Girls Code</span>
          </a>
          <nav aria-label="Main" className="flex items-center gap-1 sm:gap-3">
            <Link href="/events" aria-current="page" className={`inline-flex h-11 items-center rounded-lg px-3 text-base font-medium text-ink underline decoration-[var(--primary)] decoration-2 underline-offset-8 ${FOCUS}`}>
              Events
            </Link>
            <a href="https://www.wearebgc.org" className={`inline-flex h-11 items-center rounded-lg px-3 text-base font-medium text-ink hover:underline max-sm:hidden ${FOCUS}`}>
              wearebgc.org
            </a>
            {entry && (
              <Link
                href={entry.signedIn ? "/dashboard" : "/login"}
                className={`inline-flex h-11 items-center justify-center rounded-full bg-primary px-5 text-base font-semibold text-[var(--on-primary)] transition-colors hover:bg-primary-hover ${FOCUS}`}
              >
                {entry.signedIn ? "My dashboard" : "Sign in"}
              </Link>
            )}
          </nav>
        </div>
      </header>
      <div className="events-stripe" aria-hidden="true" />
    </div>
  );
}
