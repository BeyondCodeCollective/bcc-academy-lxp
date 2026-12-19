// The BCC page hero band: one title size, line height, spacing and subtitle style for Events and
// every Library page. Sizes live in globals.css under [data-bcc-hero]; do not set them here.
export function BccHero({
  title,
  intro,
  back,
  compact = false,
}: {
  title: string;
  intro?: React.ReactNode;
  /** Part pages: the way back, shown above the title. */
  back?: React.ReactNode;
  /** Shorter hero, for pages worked beside another window (Code Along steps). */
  compact?: boolean;
}) {
  return (
    <header data-events-directory-hero data-bcc-hero className="bg-[var(--events-hero,var(--paper-tint))] text-[var(--events-hero-ink,var(--ink))]">
      <div className={`mx-auto w-full max-w-7xl px-4 sm:px-6 ${compact ? "pt-3 pb-3 sm:pt-6 sm:pb-5" : "pt-8 pb-6 sm:pt-10 sm:pb-8"}`}>
        {back}
        <h1 data-bcc-hero-title={compact ? "compact" : "series"} data-library-title={compact ? "compact" : "series"} className={`${back ? "mt-2 sm:mt-4" : ""} max-w-4xl font-display font-black`}>{title}</h1>
        {intro && <p className="mt-4 max-w-xl text-base text-black/80 sm:text-lg">{intro}</p>}
      </div>
    </header>
  );
}
