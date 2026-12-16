import Link from "next/link";
import { CheckCircle, Circle } from "@phosphor-icons/react/dist/ssr";
import { thumbUrl, videoHref, type LibrarySeries, type ProgressRow } from "@/lib/library/data";

// The ordered videos of a series, with the watched state of each. `currentId` highlights the
// video being played.
export function VideoList({ series, progress, currentId }: { series: LibrarySeries; progress: Map<string, ProgressRow>; currentId?: string }) {
  return (
    <ol className="space-y-3">
      {series.videos.map((v, i) => {
        const watched = progress.get(v.id)?.watched === true;
        const current = v.id === currentId;
        return (
          <li key={v.id}>
            <Link
              href={videoHref(series.slug, v)}
              aria-current={current ? "page" : undefined}
              className={`flex items-center gap-3 border p-3 transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] ${current ? "border-ink bg-[var(--paper-tint)]" : "border-[var(--rule)]"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {thumbUrl(v) ? <img src={thumbUrl(v)!} alt="" loading="lazy" className="h-14 w-24 shrink-0 bg-black/10 object-cover" /> : <span aria-hidden="true" className="h-14 w-24 shrink-0 bg-black/10" />}
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-xs uppercase tracking-[0.12em] text-ink-faint">Part {i + 1}</span>
                <span className="block text-sm font-semibold leading-snug text-ink sm:text-base">{v.title}</span>
                {v.channel_name && <span className="block truncate text-xs text-ink-faint">{v.channel_name}</span>}
              </span>
              {watched ? (
                <CheckCircle size={24} weight="fill" aria-label="Watched" className="shrink-0 text-[var(--primary)]" />
              ) : (
                <Circle size={24} aria-label="Not watched yet" className="shrink-0 text-ink-faint" />
              )}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
