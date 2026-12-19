import Link from "next/link";
import { CheckCircle, Circle } from "@phosphor-icons/react/dist/ssr";
import { thumbUrl, videoHref, type LibrarySeries, type ProgressRow } from "@/lib/library/data";

// The playlist beside the player: series name and progress on top, then the ordered episodes with
// a watched tick on each. `currentId` highlights the episode being played.
export function VideoList({ series, progress, currentId, signedIn, watched }: { series: LibrarySeries; progress: Map<string, ProgressRow>; currentId?: string; signedIn: boolean; watched: number }) {
  const total = series.videos.length;
  return (
    <aside aria-labelledby="playlist-title" data-playlist className="border border-[var(--rule)] lg:sticky lg:top-6 lg:flex lg:max-h-[calc(100svh-3rem)] lg:flex-col">
      <div className="border-b border-[var(--rule)] p-4">
        <p className="font-mono text-xs uppercase tracking-[0.12em] text-ink-faint">{series.category} · {series.platform}</p>
        <h2 id="playlist-title" className="mt-1 text-lg font-semibold leading-snug text-ink">{series.title}</h2>
        {series.description && <p className="mt-1 line-clamp-3 text-sm text-ink-faint">{series.description}</p>}
        {signedIn && (
          <>
            <p className="mt-3 text-sm font-semibold text-ink">{watched} of {total} watched</p>
            <div className="mt-1.5 h-2 w-full border border-ink" role="presentation">
              <div className="h-full bg-ink" style={{ width: `${Math.round((watched / Math.max(total, 1)) * 100)}%` }} />
            </div>
          </>
        )}
      </div>
      <ol className="divide-y divide-[var(--rule)] overflow-y-auto">
        {series.videos.map((v, i) => {
          const done = progress.get(v.id)?.watched === true;
          const current = v.id === currentId;
          return (
            <li key={v.id}>
              <Link
                href={videoHref(series, v)}
                aria-current={current ? "page" : undefined}
                className={`flex items-center gap-3 p-3 transition-colors hover:bg-[var(--paper-tint)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--primary)] ${current ? "bg-[var(--paper-tint)] shadow-[inset_4px_0_0_var(--primary)]" : ""}`}
              >
                <span aria-hidden="true" className="w-5 shrink-0 text-center font-mono text-sm text-ink-faint">{i + 1}</span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {thumbUrl(v) ? <img src={thumbUrl(v)!} alt="" loading="lazy" className="h-12 w-20 shrink-0 bg-black/10 object-cover" /> : <span aria-hidden="true" className="h-12 w-20 shrink-0 bg-black/10" />}
                <span className="min-w-0 flex-1 text-sm font-semibold leading-snug text-ink">{v.title}</span>
                {done ? (
                  <CheckCircle size={22} weight="fill" aria-label="Watched" className="shrink-0 text-[var(--primary)]" />
                ) : (
                  <Circle size={22} aria-label="Not watched yet" className="shrink-0 text-ink-faint" />
                )}
              </Link>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
