import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { getSessionContext } from "@/lib/auth/session";
import { continueTarget, getLibrary, getProgress, groupByCategory, videoHref, watchedCount } from "@/lib/library/data";
import { LibraryShell } from "@/components/library/shell";
import { startTarget } from "@/lib/library/series-start";
import { SeriesCard } from "@/components/library/series-card";

export const dynamic = "force-dynamic";

export const metadata = { title: "Library | Beyond Code Collective" };

export default async function LibraryPage() {
  const ctx = await getSessionContext();
  const userId = ctx?.userId ?? null;
  const [series, progress] = await Promise.all([getLibrary(), getProgress(userId)]);
  const groups = groupByCategory(series);
  const resume = continueTarget(series, progress);
  let index = 0;
  return (
    <LibraryShell
      signedIn={Boolean(userId)}
      title="Library"
      index
      intro="Free video series you can watch any time. Pick a topic, choose a platform, and work through it in order."
    >
      {resume && (
        <Link
          href={videoHref(resume.series.slug, resume.video)}
          className="mt-8 flex items-center justify-between gap-4 border border-[var(--rule)] p-4 hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] sm:p-5"
        >
          <span className="min-w-0">
            <span className="block font-mono text-xs uppercase tracking-[0.12em] text-ink-faint">Continue where you left off</span>
            <span className="mt-1 block truncate text-lg font-semibold text-ink">{resume.video.title}</span>
            <span className="block text-sm text-ink-faint">{resume.series.title}</span>
          </span>
          <ArrowRight size={22} weight="bold" aria-hidden="true" className="shrink-0" />
        </Link>
      )}
      {groups.length === 0 && <p className="mt-10 text-ink-faint">New series are on the way. Check back soon.</p>}
      {groups.map((g) => (
        <section key={g.category} aria-labelledby={`cat-${g.category}`} className="mt-10">
          <h2 id={`cat-${g.category}`} className="font-display text-3xl font-black sm:text-4xl">{g.category}</h2>
          <ul data-bcc-board className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {g.series.map((s) => {
              const t = startTarget(s, progress);
              return <SeriesCard key={s.id} s={s} index={index++} watched={watchedCount(s, progress)} nextHref={t ? videoHref(s.slug, t.video) : undefined} />;
            })}
          </ul>
        </section>
      ))}
    </LibraryShell>
  );
}
