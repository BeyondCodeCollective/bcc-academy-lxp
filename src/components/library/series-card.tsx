import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { thumbUrl, type LibrarySeries } from "@/lib/library/data";

// One series as a flyer on the board, the same card the Events page uses. Always links to the
// episode the learner should watch next (passed as `href`).
const TONES = ["peach", "cobalt", "lemon", "forest"] as const;
const TILTS = [1.5, -1.5, 2, -2];

export function SeriesCard({ s, index, watched, category, href }: { s: LibrarySeries; index: number; watched: number; category?: string; href?: string }) {
  const total = s.videos.length;
  // The group heading already says "Code Along", so the card does not repeat it.
  const title = category && s.title.toLowerCase().startsWith(`${category.toLowerCase()}:`) ? s.title.slice(category.length + 1).trim() : s.title;
  const done = total > 0 && watched >= total;
  const cta = done ? "Watch again" : watched > 0 ? "Continue" : "Start watching";
  return (
    <li data-bcc-flyer data-tone={TONES[index % TONES.length]} style={{ "--tilt": `${TILTS[index % TILTS.length]}deg` } as React.CSSProperties}>
      <div data-bcc-flyer-photo>
        {s.videos[0] && thumbUrl(s.videos[0]) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumbUrl(s.videos[0])!} alt="" loading="lazy" />
        ) : (
          <span className="font-mono">[ {s.platform} ]</span>
        )}
      </div>
      <p className="font-mono text-[0.8125rem] uppercase tracking-[0.12em]">
        {s.platform} · {total} {total === 1 ? "video" : "videos"}
      </p>
      <h3 className="font-display" data-bcc-flyer-title>
        <Link href={href ?? `/library/${s.slug}`} className="outline-none after:absolute after:inset-0 after:content-['']">
          {title}
        </Link>
      </h3>
      {s.description && <p data-bcc-flyer-blurb>{s.description}</p>}
      {watched > 0 && (
        <div>
          <div className="h-2 w-full border border-current" role="presentation">
            <div className="h-full bg-current" style={{ width: `${Math.round((watched / Math.max(total, 1)) * 100)}%` }} />
          </div>
          <p className="mt-1.5 text-sm">{watched} of {total} watched</p>
        </div>
      )}
      <span data-bcc-flyer-cta className="font-mono">
        {cta}
        <ArrowRight size={16} weight="bold" aria-hidden="true" />
      </span>
    </li>
  );
}
