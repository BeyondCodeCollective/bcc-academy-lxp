import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session";
import { LEARN_PAGE } from "@/lib/bcc-site-nav";
import { getLibrary, getProgress, videoHref, watchedCount } from "@/lib/library/data";
import { LibraryShell } from "@/components/library/shell";
import { SeriesCard } from "@/components/library/series-card";
import { TopicFilter } from "@/components/library/topic-filter";
import { startTarget } from "@/lib/library/series-start";
import { LEARN_LIVE } from "@/lib/bcc-site-nav";
import { LIBRARY_TOPICS } from "@/lib/library/topics";

export const dynamic = "force-dynamic";

export const metadata = { title: "Library | Beyond Code Collective" };

export default async function LibraryPage() {
  const ctx = await getSessionContext();
  // Signed-out visitors browse the one Learn page on the marketing site; the index here is for learners and their progress.
  if (!ctx) redirect(LEARN_PAGE);
  const userId = ctx?.userId ?? null;
  const [series, progress] = await Promise.all([getLibrary(), getProgress(userId)]);
  // One flat catalog: topics in chip order, then the order series were added within a topic.
  const topicRank = (c: string) => (LIBRARY_TOPICS as readonly string[]).indexOf(c) + 1 || LIBRARY_TOPICS.length + 1;
  const ordered = [...series].sort((a, b) => topicRank(a.category) - topicRank(b.category) || a.position - b.position);
  const startHref = (s: (typeof series)[number], p: typeof progress) => { const t = startTarget(s, p); return t ? videoHref(s, t.video) : undefined; };
  const items: { topic: string; node: React.ReactNode }[] = ordered.map((s, i) => ({
    topic: s.category,
    node: <SeriesCard s={s} category={s.category} index={i} watched={watchedCount(s, progress)} href={startHref(s, progress)} />,
  }));
  return (
    <LibraryShell
      signedIn={Boolean(userId)}
      title="Free video series"
      intro={
        <>
          Watch any time, in order. Want it live? <a href={LEARN_LIVE} className="font-semibold underline decoration-black/30 underline-offset-4 hover:text-[var(--primary)]">Join an upcoming session.</a>
        </>
      }
    >
      {series.length === 0 && <p className="mt-10 text-ink-faint">New series are on the way. Check back soon.</p>}
      <TopicFilter items={items} />
    </LibraryShell>
  );
}
