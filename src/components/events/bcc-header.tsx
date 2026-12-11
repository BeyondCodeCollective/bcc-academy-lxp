// Beyond Code Collective chrome for the events pages: the cream header with the
// horizontal logo and a mono uppercase link, as on wearebcc.org. Only rendered
// for the BCC skin.

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0048ff]";

export function BccEventsHeader() {
  return (
    <header data-events-chrome className="border-b border-black bg-[#fffdf7]">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:h-20 sm:px-6 lg:px-8">
        <a href="https://www.wearebcc.org" aria-label="Beyond Code Collective home" className={`flex h-11 items-center ${FOCUS}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/bcc/bcc-logo-horizontal-black.png" alt="Beyond Code Collective" className="h-6 w-auto sm:h-7" />
        </a>
        <a href="https://www.wearebcc.org" className={`font-mono inline-flex h-11 items-center text-xs hover:text-[#0048ff] ${FOCUS}`}>
          wearebcc.org
        </a>
      </div>
    </header>
  );
}
