import { bccFontClass } from "./bcc-font";

// Loading shapes for the public events routes. Each one mirrors its real page (same shell, same
// grid, same breakpoints) so nothing jumps when the page arrives. Tokens only: the BCC skin's
// hero tint and ink come from the same CSS variables the real pages use.

const BLOCK = "bg-paper-tint";

function SiteHeaderBar() {
  return (
    <div aria-hidden="true">
      <div className="h-10 bg-[var(--events-hero,var(--paper-tint))]" />
      <div className="flex h-16 items-center justify-between border-b border-[var(--rule)] px-4 sm:px-6">
        <div className={`h-6 w-28 ${BLOCK}`} />
        <div className={`h-6 w-24 ${BLOCK}`} />
      </div>
    </div>
  );
}

function Shell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div data-events-directory data-events-skin="bcc" className={`min-h-screen bg-white text-ink ${bccFontClass}`} role="status" aria-busy="true" aria-label={label}>
      <SiteHeaderBar />
      {children}
    </div>
  );
}

export function EventsListSkeleton() {
  return (
    <Shell label="Loading events">
      <div aria-hidden="true" className="animate-pulse">
        <div className="bg-[var(--events-hero,var(--paper-tint))]">
          <div className="mx-auto w-full max-w-7xl px-4 pt-12 pb-10 sm:px-6 sm:pt-16 sm:pb-14">
            <div className="h-4 w-32 bg-black/10" />
            <div className="mt-4 h-12 w-56 bg-black/10 sm:h-16 sm:w-80" />
            <div className="mt-5 h-5 w-full max-w-xl bg-black/10" />
          </div>
        </div>
        <div className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <li key={i} className={`overflow-hidden rounded-2xl ${BLOCK}/60`}>
                <div className={`aspect-[16/9] ${BLOCK}`} />
                <div className="space-y-3 p-5">
                  <div className={`h-5 w-3/4 rounded ${BLOCK}`} />
                  <div className={`h-4 w-1/2 rounded ${BLOCK}`} />
                  <div className={`h-6 w-2/3 rounded-full ${BLOCK}`} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Shell>
  );
}

export function EventDetailSkeleton() {
  return (
    <Shell label="Loading event">
      <div aria-hidden="true" className="animate-pulse">
        <div className="bg-[var(--events-hero,var(--paper-tint))]">
          <div className="mx-auto flex h-[4.5rem] w-full max-w-7xl items-center px-4 sm:px-6">
            <div className="h-4 w-28 bg-black/10" />
          </div>
        </div>
        <div className="mx-auto w-full max-w-6xl px-4 pt-8 pb-16 sm:px-6">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-12">
            <div className="lg:col-start-2 lg:row-start-1">
              <div className="flex items-start gap-3">
                <div className="h-14 w-12 shrink-0 bg-black/10" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-8 w-full bg-black/10" />
                  <div className="h-8 w-2/3 bg-black/10" />
                </div>
              </div>
              <div className="mt-5 space-y-3">
                <div className={`h-5 w-5/6 ${BLOCK}`} />
                <div className={`h-5 w-3/4 ${BLOCK}`} />
                <div className={`h-5 w-2/3 ${BLOCK}`} />
              </div>
              <div className="mt-5 space-y-3">
                <div className={`h-4 w-24 ${BLOCK}`} />
                <div className={`h-5 w-40 ${BLOCK}`} />
                <div className="flex gap-2 pt-1">
                  <div className={`h-6 w-20 rounded-full ${BLOCK}`} />
                  <div className={`h-6 w-24 rounded-full ${BLOCK}`} />
                  <div className={`h-6 w-16 rounded-full ${BLOCK}`} />
                </div>
              </div>
              <div className="mt-6 space-y-3">
                <div className={`h-4 w-28 ${BLOCK}`} />
                <div className="h-7 w-44 bg-black/10" />
                <div className={`h-12 w-full rounded-lg ${BLOCK}`} />
                <div className={`h-12 w-full rounded-lg ${BLOCK}`} />
                <div className="h-12 w-full rounded-lg bg-black/10" />
              </div>
            </div>
            <div className="min-w-0 lg:col-start-1 lg:row-start-1">
              <div className={`aspect-[16/9] rounded-2xl ${BLOCK}`} />
              <div className="mt-8 space-y-3">
                <div className="h-6 w-40 bg-black/10" />
                <div className={`h-4 w-full max-w-prose ${BLOCK}`} />
                <div className={`h-4 w-full max-w-prose ${BLOCK}`} />
                <div className={`h-4 w-4/5 max-w-prose ${BLOCK}`} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </Shell>
  );
}
