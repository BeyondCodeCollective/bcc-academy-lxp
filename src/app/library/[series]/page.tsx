import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { getSessionContext } from "@/lib/auth/session";
import { getLibrary, getProgress, videoHref, watchedCount } from "@/lib/library/data";
import { LibraryShell } from "@/components/library/shell";
import { VideoList } from "@/components/library/video-list";
import { CodeAlongSeries } from "@/components/library/code-along-series";
import { isCodeAlong, mainCtaLabel, startTarget } from "@/lib/library/series-start";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ series: string }> };

export async function generateMetadata({ params }: Params) {
  const { series } = await params;
  const s = (await getLibrary()).find((x) => x.slug === series);
  return { title: s ? `${s.title} | Library | Beyond Code Collective` : "Library" };
}

export default async function SeriesPage({ params }: Params) {
  const { series: slug } = await params;
  const ctx = await getSessionContext();
  const [all, progress] = await Promise.all([getLibrary(), getProgress(ctx?.userId ?? null)]);
  const series = all.find((s) => s.slug === slug);
  if (!series) notFound();
  const total = series.videos.length;
  const watched = watchedCount(series, progress);
  if (isCodeAlong(series)) return <CodeAlongSeries series={series} progress={progress} signedIn={Boolean(ctx)} />;
  const target = startTarget(series, progress);
  const next = target?.video;
  return (
    <LibraryShell
      signedIn={Boolean(ctx)}
      title={series.title}
      intro={series.description ?? undefined}
      back={{ title: "All series", href: "/library" }}
    >
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-12">
        <div className="min-w-0 lg:col-start-1">
          <VideoList series={series} progress={progress} />
        </div>
        <aside className="lg:col-start-2 lg:row-start-1">
          <div className="border border-[var(--rule)] p-5 lg:sticky lg:top-6">
            <p className="font-mono text-xs uppercase tracking-[0.12em] text-ink-faint">{series.category} · {series.platform}</p>
            {ctx && (
              <>
              <p className="mt-2 text-lg font-semibold text-ink">
                {watched} of {total} watched
              </p>
              <div className="mt-2 h-2 w-full border border-ink" role="presentation">
                <div className="h-full bg-ink" style={{ width: `${Math.round((watched / Math.max(total, 1)) * 100)}%` }} />
              </div>
              </>
            )}
            {next && (
              <Link
                href={videoHref(series, next)}
                className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 bg-ink px-5 font-mono text-base text-white hover:bg-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
              >
                {target && mainCtaLabel(target)}
                <ArrowRight size={16} weight="bold" aria-hidden="true" />
              </Link>
            )}
            {!ctx && (
              <p className="mt-3 text-sm">
                <Link href={`/login?next=${encodeURIComponent(`/library/${series.slug}`)}`} className="font-semibold text-ink underline underline-offset-2 hover:text-[var(--primary)]">Sign in to save your progress</Link>
              </p>
            )}
          </div>
        </aside>
      </div>
    </LibraryShell>
  );
}
