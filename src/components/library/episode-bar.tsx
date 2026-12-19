import Link from "next/link";
import { ArrowLeft, ArrowRight } from "@phosphor-icons/react/dist/ssr";

const LINK = "inline-flex min-h-11 items-center gap-2 px-2 font-mono text-sm hover:text-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]";

// Sits right under the episode title: where you are, plus previous and next. The full list lives
// beside the player as the playlist.
export function EpisodeBar({ index, total, prevHref, nextHref }: { index: number; total: number; prevHref?: string; nextHref?: string }) {
  return (
    <div data-episode-bar className="mt-3 flex flex-wrap items-center justify-between gap-x-3 border-y border-[var(--rule)] py-0.5">
      <p className="font-mono text-sm font-semibold text-ink">Episode {index + 1} of {total}</p>
      <div className="flex items-center">
        {prevHref && (
          <Link href={prevHref} className={LINK}>
            <ArrowLeft size={16} weight="bold" aria-hidden="true" /> Previous
          </Link>
        )}
        {nextHref && (
          <Link href={nextHref} className={LINK}>
            Next <ArrowRight size={16} weight="bold" aria-hidden="true" />
          </Link>
        )}
      </div>
    </div>
  );
}
