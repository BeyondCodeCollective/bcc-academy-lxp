import Link from "next/link";
import { ArrowRight, Check, Play } from "@phosphor-icons/react/dist/ssr";
import { thumbUrl, videoHref, type LibrarySeries, type ProgressRow } from "@/lib/library/data";
import { partStates, startTarget, type PartState } from "@/lib/library/series-start";
import { BccSiteHeader } from "@/components/events/bcc-site-header";
import { BccAppHeader } from "@/components/bcc/app-header";
import { LibraryCrumbs } from "@/components/library/crumbs";
import { bccFontClass } from "@/components/events/bcc-font";

// The series page for Code Along: the course home (progress, the parts, where learners come
// back). Its own sky-blue look, carried over from wearebcc.org/code-along. Other Library series
// keep the shared Library shell. Black text on the sky blue (#91c0d1) measures 10.7:1.
const SKY = "bg-[#91c0d1]";
const LEMON = "bg-[rgb(244_255_112)]";
const BTN = "inline-flex min-h-12 items-center justify-center gap-2.5 border border-black px-6 font-mono text-[0.9375rem] uppercase tracking-[0.04em] focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-black";
const BTN_SOLID = `${BTN} bg-black text-white hover:border-[var(--primary)] hover:bg-[var(--primary)]`;
const BTN_LINE = `${BTN} bg-transparent text-black hover:bg-black hover:text-white`;

/** "Code Along: build a music app" -> ["Build a", "music app"]; the tail is highlighted. */
function splitTitle(title: string): [string, string] {
  const t = title.replace(/^code along:\s*/i, "").trim();
  const clean = t.charAt(0).toUpperCase() + t.slice(1);
  const words = clean.split(/\s+/);
  if (words.length < 3) return ["", clean];
  return [words.slice(0, -2).join(" "), words.slice(-2).join(" ")];
}

const STATE_LABEL: Record<PartState, string> = { watched: "Watched", next: "Up next", todo: "Not started" };

export function CodeAlongSeries({ series, progress, signedIn }: { series: LibrarySeries; progress: Map<string, ProgressRow>; signedIn: boolean }) {
  const total = series.videos.length;
  const target = startTarget(series, progress);
  const states = partStates(series, progress);
  const watched = target?.watched ?? 0;
  const [lead, tail] = splitTitle(series.title);
  const pct = Math.round((watched / Math.max(total, 1)) * 100);
  const first = series.videos[0];
  const partNo = (target?.index ?? 0) + 1;
  const heroCta = !target ? null : target.done ? "Watch again" : watched === 0 ? "Start episode 1" : `Continue episode ${partNo}`;

  return (
    <div data-events-directory data-events-skin="bcc" data-code-along className={`min-h-screen bg-white text-ink ${bccFontClass}`}>
      {signedIn ? <BccAppHeader /> : <BccSiteHeader signedIn={false} library current="library" />}
      <header data-code-along-hero className={`${SKY} border-b border-black pb-14 pt-6 text-black sm:pb-[72px]`}>
        <div className="mx-auto w-full max-w-[1180px] px-5 sm:px-10">
          <LibraryCrumbs trail={{ series: { title: series.title, href: `/library/${series.slug}` } }} />
          <div className="mt-6 grid items-center gap-10 min-[900px]:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] min-[900px]:gap-14">
            <div>
              <div className="flex items-center gap-5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/code-along/ca-logo-music.png" alt="Code Along" className="size-[88px] flex-none border border-black bg-[rgb(237_254_250)] shadow-[6px_6px_0_#000] sm:size-[120px]" />
                <div className="flex flex-wrap gap-2 font-mono text-[0.8125rem] uppercase leading-tight">
                  <span className="bg-[rgb(8_21_38)] px-3 py-[7px] text-[rgb(244_255_112)]">Code Along</span>
                  <span className="border border-black bg-[rgb(237_254_250)] px-3 py-[6px]">{series.platform}</span>
                  <span className="border border-black bg-[rgb(237_254_250)] px-3 py-[6px]">{total} {total === 1 ? "episode" : "episodes"}</span>
                </div>
              </div>
              <h1 data-library-title="series" className="mt-7 max-w-[11ch] text-balance font-display text-[clamp(3rem,6.4vw,5.75rem)] font-bold uppercase leading-[1.05]! tracking-[-0.02em] text-black! sm:max-w-none">
                {lead && <><span className="relative">{lead}</span>{" "}</>}
                <span className={`${LEMON} px-2.5 [box-decoration-break:clone]`}>{tail}</span>
              </h1>
              {series.description && <p className="mt-5 max-w-[34rem] text-xl">{series.description} Watch an episode, build along, then come back for the next.</p>}
              <div className="mt-8 max-w-[34rem]">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-xl font-medium">{watched} of {total} watched</p>
                  <p className="font-mono text-[0.8125rem] uppercase">{pct}% done</p>
                </div>
                <ol aria-label="Episodes" className="mt-4 divide-y divide-black border border-black bg-[rgb(237_254_250)]">
                  {series.videos.map((v, i) => (
                    <li key={v.id}>
                      <Link href={videoHref(series, v)} aria-current={target && !target.done && i === target.index ? "step" : undefined} className="flex min-h-12 items-center gap-3 px-3 py-2 hover:bg-white focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-black">
                        <span className={`grid size-8 flex-none place-items-center border border-black font-display text-xl font-bold leading-none ${states[i] === "watched" ? "bg-black text-white" : states[i] === "next" ? LEMON : "bg-white"}`}>
                          {states[i] === "watched" ? <Check size={16} weight="bold" aria-label="Watched" /> : i + 1}
                        </span>
                        <span className="min-w-0 flex-1 text-base font-medium leading-snug">{v.title.replace(/^episode \d+:\s*/i, "")}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </div>
              {target && heroCta && (
                <div className="mt-6 flex flex-wrap gap-3">
                  <Link href={videoHref(series, target.video)} className={`${BTN_SOLID} w-full sm:w-auto`}>
                    {heroCta}
                    <ArrowRight size={16} weight="bold" aria-hidden="true" />
                  </Link>
                  {watched > 0 && !target.done && target.index > 0 && first && (
                    <Link href={videoHref(series, first)} className={`${BTN_LINE} w-full sm:w-auto`}>Episode 1 again</Link>
                  )}
                </div>
              )}
              {!signedIn && <p className="mt-4 max-w-[34rem] text-base">Free to watch. You will be asked to sign up or log in when you press play.</p>}
            </div>
            {target && (
              <div>
                <Link href={videoHref(series, target.video)} className="relative block border border-black bg-black shadow-[8px_8px_0_#000] min-[900px]:shadow-[12px_12px_0_#000]" aria-label={`${target.done ? "Watch again" : watched === 0 ? "Start" : "Continue"}: ${target.video.title}`}>
                  {thumbUrl(target.video) && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={thumbUrl(target.video)!} alt="" className="aspect-video w-full object-cover" />
                  )}
                  <span className={`absolute left-0 top-0 border-b border-r border-black ${LEMON} px-3 py-1.5 font-mono text-[0.8125rem] uppercase`}>
                    {target.done ? "Watch again" : watched === 0 ? "Start here" : "Up next"} · Episode {partNo}
                  </span>
                  <span className="absolute left-1/2 top-1/2 grid size-[76px] -translate-x-1/2 -translate-y-1/2 place-items-center bg-black text-[rgb(244_255_112)]" aria-hidden="true">
                    <Play size={32} weight="fill" />
                  </span>
                </Link>
                <p className="mt-7 font-display text-3xl font-bold uppercase leading-[1.05]! tracking-[-0.01em]">{target.video.title.replace(/^episode \d+:\s*/i, "")}</p>
              </div>
            )}
          </div>
        </div>
      </header>

      <section aria-labelledby="ca-parts" className="bg-[rgb(237_254_250)] pb-16 pt-14 sm:pb-[72px] sm:pt-[72px]">
        <div className="mx-auto w-full max-w-[1180px] px-5 sm:px-10">
          <h2 id="ca-parts" className="font-display text-[clamp(2.25rem,4vw,3.5rem)] font-bold uppercase leading-[1.05]! tracking-[-0.02em] text-black!">The {total} episodes</h2>
          <p className="mt-3 max-w-xl text-[1.1875rem]">Go in order. Each episode picks up where the last one stopped.</p>
          <ol className="mt-10 grid gap-10 min-[900px]:grid-cols-2">
            {series.videos.map((v, i) => {
              const st = states[i];
              const label = st === "watched" ? "Watch again" : st === "next" ? (watched === 0 ? "Start episode 1" : `Continue episode ${i + 1}`) : `Start episode ${i + 1}`;
              return (
                <li key={v.id} data-part-state={st} className={`flex flex-col border border-black bg-white ${st === "next" ? "shadow-[6px_6px_0_#000] min-[900px]:shadow-[10px_10px_0_#000]" : ""}`}>
                  <Link href={videoHref(series, v)} tabIndex={-1} aria-hidden="true" className="relative block border-b border-black bg-black">
                    {thumbUrl(v) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={thumbUrl(v)!} alt="" loading="lazy" className={`aspect-video w-full object-cover ${st === "watched" ? "saturate-[0.6]" : ""}`} />
                    ) : (
                      <span className="block aspect-video w-full" />
                    )}
                    <span className={`absolute left-0 top-0 grid h-14 min-w-14 place-items-center border-b border-r border-black font-display text-4xl font-bold leading-none ${st === "next" ? LEMON : SKY}`}>{i + 1}</span>
                  </Link>
                  <div className="flex flex-1 flex-col gap-3.5 p-5 sm:p-6">
                    <span className={`inline-flex items-center gap-2 self-start border border-black px-2.5 py-1 font-mono text-[0.8125rem] uppercase ${st === "watched" ? SKY : st === "next" ? LEMON : "bg-white"}`}>
                      {st === "watched" && <Check size={14} weight="bold" aria-hidden="true" />}
                      {STATE_LABEL[st]}
                    </span>
                    <h3 className="text-balance font-display text-[clamp(1.75rem,2.6vw,2.25rem)] font-bold uppercase leading-[1.05]! tracking-[-0.01em] text-black!">
                      <Link href={videoHref(series, v)} className="outline-none hover:underline focus-visible:underline">{v.title.replace(/^episode \d+:\s*/i, "")}</Link>
                    </h3>
                    {v.channel_name && <p className="text-base text-black/70">{v.channel_name}</p>}
                    <Link href={videoHref(series, v)} className={`${st === "next" ? BTN_SOLID : BTN_LINE} mt-auto w-full self-start sm:w-auto`}>
                      {label}
                      {st === "next" && <ArrowRight size={16} weight="bold" aria-hidden="true" />}
                    </Link>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <section className="bg-[rgb(8_21_38)] py-14 text-[rgb(237_254_250)]">
        <div className="mx-auto w-full max-w-[1180px] px-5 sm:px-10">
          <p className="max-w-[52rem] text-balance font-display text-[clamp(1.75rem,3.4vw,2.75rem)] font-bold uppercase leading-[1.2]! tracking-[-0.02em]">
            <span className="relative">Free to watch.</span> <span className={`${LEMON} px-2.5 text-black whitespace-nowrap`}>Your progress is saved</span> <span className="relative">to your account.</span>
          </p>
        </div>
      </section>
    </div>
  );
}
