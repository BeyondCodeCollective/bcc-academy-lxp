import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { getSessionContext } from "@/lib/auth/session";
import { continueTarget, getLibrary, getProgress, videoHref, watchedCount } from "@/lib/library/data";
import { LibraryShell } from "@/components/library/shell";
import { SeriesCard } from "@/components/library/series-card";
import { LiveStrip } from "@/components/library/live-strip";
import { nextBccSessions } from "@/lib/library/live-strip";
import { TopicFilter } from "@/components/library/topic-filter";
import { startTarget } from "@/lib/library/series-start";
import { LIBRARY_TOPICS } from "@/lib/library/topics";

export const dynamic = "force-dynamic";

export const metadata = { title: "Library | Beyond Code Collective" };

export default async function LibraryPage() {
  const ctx = await getSessionContext();
  const userId = ctx?.userId ?? null;
  const [series, progress, sessions] = await Promise.all([getLibrary(), getProgress(userId), nextBccSessions(2)]);
  // One flat catalog: topics in chip order, then the order series were added within a topic.
  const topicRank = (c: string) => (LIBRARY_TOPICS as readonly string[]).indexOf(c) + 1 || LIBRARY_TOPICS.length + 1;
  const ordered = [...series].sort((a, b) => topicRank(a.category) - topicRank(b.category) || a.position - b.position);
  const resume = continueTarget(series, progress);
  const startHref = (s: (typeof series)[number], p: typeof progress) => { const t = startTarget(s, p); return t ? videoHref(s, t.video) : undefined; };
  const items: { topic: string; node: React.ReactNode }[] = ordered.map((s, i) => ({
    topic: s.category,
    node: <SeriesCard s={s} category={s.category} index={i} watched={watchedCount(s, progress)} href={startHref(s, progress)} />,
  }));
  return (
    <LibraryShell
      signedIn={Boolean(userId)}
      title="Free video series"
      intro="Start any time, in order, and keep going at your own pace."
    >
      <LiveStrip sessions={sessions} />
      {resume && (
        <Link
          href={videoHref(resume.series, resume.video)}
          className="mt-8 flex items-center justify-between gap-4 border border-[var(--rule)] p-4 hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] sm:p-5"
        >
          <span className="min-w-0">
            <span className="block font-mono text-xs uppercase tracking-[0.12em] text-ink-faint">Continue where you left off</span>
            <span className="mt-1 block truncate text-lg font-semibold text-ink">{resume.video.title}</span>
            <span className="block text-sm text-ink-faint">{resume.series.title} · Episode {resume.series.videos.findIndex((v) => v.id === resume.video.id) + 1}</span>
          </span>
          <ArrowRight size={22} weight="bold" aria-hidden="true" className="shrink-0" />
        </Link>
      )}
      {series.length === 0 && <p className="mt-10 text-ink-faint">New series are on the way. Check back soon.</p>}
      <TopicFilter items={items} />
    </LibraryShell>
  );
}
