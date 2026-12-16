import { bccFontClass } from "@/components/events/bcc-font";

// Loading shapes for the Library routes, built like the events skeletons: the real page's shell,
// grid and breakpoints, with the flyer data attributes so card shapes and tones come from the
// same CSS as the finished page.

const TONES = ["peach", "cobalt", "lemon", "forest"] as const;
const TILTS = [1.5, -1.5, 2, -2];

function Frame({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div data-events-directory data-events-skin="bcc" className={`min-h-screen bg-white text-ink ${bccFontClass}`} role="status" aria-busy="true" aria-label={label}>
      <div aria-hidden="true">
        <div className="h-10 bg-[var(--bcc-lemon)]" />
        <div className="flex h-[3.25rem] items-center justify-between border-b border-[var(--bcc-gray-200)] bg-[var(--bcc-cream)] px-5 min-[1120px]:h-[4.5rem] sm:px-10">
          <div className="h-5 w-40 bg-black/10" />
          <div className="h-9 w-24 bg-black/10" />
        </div>
        <div className="h-10 bg-[var(--bcc-cream)] min-[1120px]:hidden" />
      </div>
      <div aria-hidden="true" className="animate-pulse">
        <div className="bg-[var(--events-hero,var(--paper-tint))]">
          <div className="mx-auto w-full max-w-7xl px-4 pt-12 pb-10 sm:px-6 sm:pt-16 sm:pb-14">
            <div className="h-5 w-40 bg-black/10" />
            <div className="mt-3 h-10 w-44 bg-black/10 sm:h-14 sm:w-64" />
            <div className="mt-4 h-6 w-full max-w-xl bg-black/10" />
          </div>
        </div>
        <div className="mx-auto w-full max-w-7xl px-4 pb-20 sm:px-6">{children}</div>
      </div>
    </div>
  );
}

function FlyerSkeleton({ index }: { index: number }) {
  const tone = TONES[index % TONES.length];
  const ink = tone === "cobalt" || tone === "forest" ? "bg-white/25" : "bg-black/15";
  return (
    <li data-bcc-flyer data-tone={tone} style={{ "--tilt": `${TILTS[index % TILTS.length]}deg` } as React.CSSProperties}>
      <div data-bcc-flyer-photo className={ink} />
      <div className={`h-4 w-32 ${ink}`} />
      <div className="space-y-2">
        <div className={`h-7 w-full ${ink}`} />
        <div className={`h-7 w-2/3 ${ink}`} />
      </div>
      <div className="space-y-2">
        <div className={`h-4 w-full ${ink}`} />
        <div className={`h-4 w-4/5 ${ink}`} />
      </div>
      <div className={`mt-auto h-11 w-full ${ink}`} />
    </li>
  );
}

export function LibraryListSkeleton() {
  return (
    <Frame label="Loading the library">
      {[0, 1].map((g) => (
        <div key={g} className="mt-10">
          <div className="h-9 w-56 bg-black/10" />
          <ul data-bcc-board className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: g === 0 ? 4 : 2 }).map((_, i) => (
              <FlyerSkeleton key={i} index={i + g * 4} />
            ))}
          </ul>
        </div>
      ))}
    </Frame>
  );
}

// A series page is a list of videos beside a progress panel, a video page a player beside the
// list. One shape serves both: a wide block on the left, a stack of rows on the right.
export function LibrarySeriesSkeleton() {
  return (
    <Frame label="Loading the series">
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12">
        <div className="aspect-video w-full bg-black/10" />
        <ul className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <li key={i} className="flex items-center gap-3 border border-[var(--rule)] p-3">
              <div className="h-14 w-24 shrink-0 bg-black/10" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-4 w-full bg-black/10" />
                <div className="h-4 w-2/3 bg-black/10" />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Frame>
  );
}
