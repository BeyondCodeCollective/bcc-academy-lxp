import { notFound, permanentRedirect } from "next/navigation";
import { after } from "next/server";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowSquareOut, Lock } from "@phosphor-icons/react/dist/ssr";
import { getSessionContext } from "@/lib/auth/session";
import { createServiceClient } from "@/lib/supabase/server";
import { creditUrl, getLibrary, getProgress, getStepProgress, getSteps, thumbUrl, videoHref } from "@/lib/library/data";
import { parsePartParam } from "@/lib/library/part-url";
import { WatchedToggle } from "@/components/library/watched-toggle";
import { LibraryShell } from "@/components/library/shell";
import { PlayerSeekProvider, VideoPlayer } from "@/components/library/player";
import { highlightCode } from "@/lib/library/highlight";
import { StepPanel } from "@/components/library/step-panel";
import { VideoList } from "@/components/library/video-list";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ series: string; video: string }> };

export async function generateMetadata({ params }: Params) {
  const { series, video } = await params;
  const all = (await getLibrary()).find((s) => s.slug === series);
  const pi = parsePartParam(video);
  const v = pi !== null ? all?.videos[pi] : all?.videos.find((x) => x.slug === video);
  return { title: v ? `${v.title} | Library | Beyond Code Collective` : "Library" };
}

export default async function VideoPage({ params }: Params) {
  const { series: slug, video: part } = await params;
  const ctx = await getSessionContext();
  const [all, progress] = await Promise.all([getLibrary(), getProgress(ctx?.userId ?? null)]);
  const series = all.find((s) => s.slug === slug);
  if (!series) notFound();
  const partIdx = parsePartParam(part);
  if (partIdx === null) {
    // Old links used the video's own slug (the YouTube id). Send them to the readable part URL.
    const old = series.videos.findIndex((v) => v.slug === part);
    if (old < 0) notFound();
    permanentRedirect(`/library/${series.slug}/part-${old + 1}`);
  }
  const idx = partIdx;
  if (idx >= series.videos.length) notFound();
  const video = series.videos[idx];
  const prev = series.videos[idx - 1];
  const next = series.videos[idx + 1];
  const watched = progress.get(video.id)?.watched === true;
  // Code Along style videos carry steps; plain videos get exactly the page they always had.
  const steps = ctx ? await getSteps(video.id) : [];
  const stepProgress = Object.fromEntries(await getStepProgress(ctx?.userId ?? null, steps));
  const codeHtml = Object.fromEntries(await Promise.all(steps.filter((s) => s.code).map(async (s) => [s.id, await highlightCode(s.code!, s.code_language)] as const)));
  const hasSteps = steps.length > 0;
  const here = videoHref(series, video);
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
      compact={hasSteps}
      trail={{ series: { title: series.title, href: `/library/${series.slug}` }, part: idx + 1 }}
    >
      <PlayerSeekProvider>
        <div className={`mt-4 grid gap-x-12 ${hasSteps ? "lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-[auto_1fr_auto]" : "lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr]"}`}>
          <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <div className={`relative mx-auto aspect-video overflow-hidden bg-black ${hasSteps ? "w-[min(100%,calc(34svh*16/9))] lg:w-full" : "w-full"}`}>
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

          </div>
          {hasSteps && (
            <div className="mt-4 min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0">
              <StepPanel
                steps={steps}
                codeHtml={codeHtml}
                progress={stepProgress}
                nextHref={next ? videoHref(series, next) : `/library/${series.slug}`}
                nextLabel={next ? "Finish and watch the next video" : "Finish and back to the series"}
              />
            </div>
          )}
          <div className="min-w-0 lg:col-start-1 lg:row-start-2">
          {(video.channel_name || ctx) && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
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
              <WatchedToggle videoId={video.id} watched={watched} />
            )}
          </div>
          )}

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

          <nav aria-label="Series navigation" className="mt-6 flex items-center justify-between gap-3">
            {prev ? (
              <Link href={videoHref(series, prev)} className="inline-flex min-h-11 items-center gap-2 font-mono text-sm hover:text-[var(--primary)]">
                <ArrowLeft size={16} weight="bold" aria-hidden="true" /> Previous
              </Link>
            ) : (
              <span />
            )}
            {next ? (
              <Link href={videoHref(series, next)} className="inline-flex min-h-11 items-center gap-2 font-mono text-sm hover:text-[var(--primary)]">
                Next <ArrowRight size={16} weight="bold" aria-hidden="true" />
              </Link>
            ) : (
              <Link href={`/library/${series.slug}`} className="inline-flex min-h-11 items-center gap-2 font-mono text-sm hover:text-[var(--primary)]">
                Back to the series <ArrowRight size={16} weight="bold" aria-hidden="true" />
              </Link>
            )}
          </nav>
          </div>
          <aside aria-label={`${series.title}, all videos`} className={`mt-8 min-w-0 lg:col-start-2 ${hasSteps ? "lg:row-start-3" : "lg:row-span-2 lg:row-start-1 lg:mt-0"}`}>
            <p className="mb-3 font-mono text-xs uppercase tracking-[0.12em] text-ink-faint">{series.title}</p>
            <VideoList series={series} progress={progress} currentId={video.id} />
          </aside>
        </div>
      </PlayerSeekProvider>
    </LibraryShell>
  );
}
