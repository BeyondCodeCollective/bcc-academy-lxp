import { bccFontClass } from "@/components/events/bcc-font";

// Loading shape for the episode page, the only Library page that renders on BCC (the index
// redirects to the Learn page and a series URL redirects to its next episode).

function Frame({ label, wide = false, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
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
          <div className="mx-auto w-full max-w-7xl px-4 pt-8 pb-6 sm:px-6 sm:pt-10 sm:pb-8">
            <div className="h-10 w-44 bg-black/10 sm:h-[4.5rem] sm:w-64" />
            <div className="mt-4 h-6 w-full max-w-xl bg-black/10" />
          </div>
        </div>
        <div className={`mx-auto w-full ${wide ? "max-w-[90rem]" : "max-w-7xl"} px-4 pb-20 sm:px-6`}>{children}</div>
      </div>
    </div>
  );
}

// A video page: episode bar, then the player beside the steps panel, at the same 90rem width.
export function LibraryVideoSkeleton() {
  return (
    <Frame label="Loading the video" wide>
      <div className="mt-3 h-12 border-y border-[var(--rule)]" />
      <div className="mt-4 grid gap-x-12 gap-y-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="aspect-video w-full bg-black/10" />
        <div className="h-72 border border-[var(--rule)] p-5 lg:h-full lg:min-h-96">
          <div className="h-5 w-40 bg-black/10" />
          <div className="mt-4 space-y-3">
            <div className="h-4 w-full bg-black/10" />
            <div className="h-4 w-4/5 bg-black/10" />
            <div className="h-4 w-2/3 bg-black/10" />
          </div>
        </div>
      </div>
    </Frame>
  );
}
