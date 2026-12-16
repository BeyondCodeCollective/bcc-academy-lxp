import { notFound } from "next/navigation";
import { after } from "next/server";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowSquareOut, Lock } from "@phosphor-icons/react/dist/ssr";
import { getSessionContext } from "@/lib/auth/session";
import { createServiceClient } from "@/lib/supabase/server";
import { creditUrl, getLibrary, getProgress, thumbUrl, videoHref } from "@/lib/library/data";
import { setWatched } from "@/lib/library/actions";
import { LibraryShell } from "@/components/library/shell";
import { VideoPlayer } from "@/components/library/player";
import { VideoList } from "@/components/library/video-list";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ series: string; video: string }> };

export async function generateMetadata({ params }: Params) {
  const { series, video } = await params;
  const v = (await getLibrary()).find((s) => s.slug === series)?.videos.find((x) => x.slug === video);
  return { title: v ? `${v.title} | Library | Beyond Code Collective` : "Library" };
}

export default async function VideoPage({ params }: Params) {
  const { series: slug, video: ytId } = await params;
  const ctx = await getSessionContext();
  const [all, progress] = await Promise.all([getLibrary(), getProgress(ctx?.userId ?? null)]);
  const series = all.find((s) => s.slug === slug);
  const idx = series?.videos.findIndex((v) => v.slug === ytId) ?? -1;
  if (!series || idx < 0) notFound();
  const video = series.videos[idx];
  const prev = series.videos[idx - 1];
  const next = series.videos[idx + 1];
  const watched = progress.get(video.id)?.watched === true;
  const here = videoHref(series.slug, video);
  const poster = thumbUrl(video);
  const credit = creditUrl(video);

  // "Continue where you left off" keys off the last video a learner opened. Insert-or-touch only
  // last_opened_at, so a watched mark is never undone by just opening the page again.
  if (ctx) {
    const userId = ctx.userId;
    after(async () => {
      await createServiceClient()
        .from("library_progress")
        .upsert({ student_id: userId, video_id: video.id, last_opened_at: new Date().toISOString() }, { onConflict: "student_id,video_id" });
    });
  }

  return (
    <LibraryShell
      signedIn={Boolean(ctx)}
      title={video.title}
      crumbs={[
        { label: series.title, href: `/library/${series.slug}` },
        { label: `Part ${idx + 1}`, href: here },
      ]}
    >
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12">
        <div className="min-w-0">
          <div className="relative aspect-video w-full overflow-hidden bg-black">
            {ctx ? (
              <VideoPlayer video={video} />
            ) : (
              <>
                {poster && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={poster} alt="" className="absolute inset-0 h-full w-full object-cover opacity-50" />
                )}
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center text-white">
                  <Lock size={32} weight="bold" aria-hidden="true" />
                  <p className="max-w-sm text-lg font-semibold">Free to watch. Sign up or log in to press play.</p>
                  <Link
                    href={`/login?next=${encodeURIComponent(here)}`}
                    className="inline-flex min-h-11 items-center justify-center gap-2 bg-[var(--bcc-lemon)] px-6 font-mono text-base text-black hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    Sign up or log in
                    <ArrowRight size={16} weight="bold" aria-hidden="true" />
                  </Link>
                </div>
              </>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            {video.channel_name ? (
              <p className="text-sm text-ink-faint">
                By{" "}
                {credit ? (
                  <a href={credit} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-ink underline underline-offset-2 hover:text-[var(--primary)]">
                    {video.channel_name}
                    <ArrowSquareOut size={14} aria-hidden="true" />
                  </a>
                ) : (
                  <span className="font-semibold text-ink">{video.channel_name}</span>
                )}
                {video.provider === "youtube" && " on YouTube"}
              </p>
            ) : (
              <span />
            )}
            {ctx && (
              <form action={setWatched}>
                <input type="hidden" name="videoId" value={video.id} />
                <input type="hidden" name="watched" value={String(!watched)} />
                <button
                  type="submit"
                  aria-pressed={watched}
                  className={`inline-flex min-h-11 items-center px-5 font-mono text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] ${watched ? "border border-ink text-ink hover:bg-[var(--paper-tint)]" : "bg-ink text-white hover:bg-[var(--primary)]"}`}
                >
                  {watched ? "Watched. Undo" : "Mark as watched"}
                </button>
              </form>
            )}
          </div>

          {video.description && <p className="mt-6 max-w-2xl whitespace-pre-line text-base leading-relaxed text-ink">{video.description}</p>}
          {video.resources.length > 0 && (
            <section aria-labelledby="resources" className="mt-6">
              <h2 id="resources" className="font-mono text-xs uppercase tracking-[0.12em] text-ink-faint">Resources</h2>
              <ul className="mt-2 space-y-1.5">
                {video.resources.map((r) => (
                  <li key={r.url}>
                    <a href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-base font-semibold text-ink underline underline-offset-2 hover:text-[var(--primary)]">
                      {r.label}
                      <ArrowSquareOut size={14} aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <nav aria-label="Series navigation" className="mt-8 flex items-center justify-between gap-3 border-t border-[var(--rule)] pt-5">
            {prev ? (
              <Link href={videoHref(series.slug, prev)} className="inline-flex min-h-11 items-center gap-2 font-mono text-sm hover:text-[var(--primary)]">
                <ArrowLeft size={16} weight="bold" aria-hidden="true" /> Previous
              </Link>
            ) : (
              <span />
            )}
            {next ? (
              <Link href={videoHref(series.slug, next)} className="inline-flex min-h-11 items-center gap-2 font-mono text-sm hover:text-[var(--primary)]">
                Next <ArrowRight size={16} weight="bold" aria-hidden="true" />
              </Link>
            ) : (
              <Link href={`/library/${series.slug}`} className="inline-flex min-h-11 items-center gap-2 font-mono text-sm hover:text-[var(--primary)]">
                Back to the series <ArrowRight size={16} weight="bold" aria-hidden="true" />
              </Link>
            )}
          </nav>
        </div>
        <aside aria-label={`${series.title}, all videos`}>
          <p className="mb-3 font-mono text-xs uppercase tracking-[0.12em] text-ink-faint">{series.title}</p>
          <VideoList series={series} progress={progress} currentId={video.id} />
        </aside>
      </div>
    </LibraryShell>
  );
}
