import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { getProgram, resolveHomeProgramSlug } from "@/lib/programs/server";
import { runningLearnerCourse } from "@/lib/auth/learner-first";
import { canSeeLibrary } from "@/lib/library/access";
import { getLibrary, getProgress, videoHref, watchedCount } from "@/lib/library/data";
import { startTarget } from "@/lib/library/series-start";
import { LIBRARY_TOPICS } from "@/lib/library/topics";
import { StaffRecordings } from "@/components/lunch-learn-hub";
import { TopicFilter } from "@/components/library/topic-filter";
import { SeriesCard } from "@/components/library/series-card";
import { comingUpForYou, continueFromCourse, continueFromLibrary, startedOnly, type ContinueItem } from "@/lib/learning-home/data";

// "Your learning": where the logo and sign-in always land on BCC hosts. Three plain sections,
// each with a calm empty state: Continue, Coming up for you, Start something new. It sits in the
// dashboard's one centered column; the padding below matches the header so the left edge never moves.
const EDGE_STYLE = { paddingInline: "clamp(16px, 2.8vw, 40px)" } as const;
const LABEL = "font-mono text-xs uppercase tracking-[0.12em] text-ink-faint";

const SHOWN = 3;

function ContinueRow({ item }: { item: ContinueItem }) {
  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="truncate text-base font-semibold text-ink sm:text-lg">{item.title}</p>
        <p className="text-sm text-ink-soft">{item.where}</p>
      </div>
      <Link href={item.href} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 border-[1.5px] border-ink px-3 text-sm font-semibold text-ink hover:bg-ink hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--bcc-cobalt)]">
        {item.action}
        <ArrowRight size={16} weight="bold" aria-hidden="true" />
      </Link>
    </li>
  );
}

export async function LearningHome({ userId, email, firstName, previewSlug = null, isStaff = false }: { userId: string; email: string | null; firstName: string; previewSlug?: string | null; isStaff?: boolean }) {
  const program = await getProgram();
  const showLibrary = await canSeeLibrary();
  const [series, progress, comingUp, running] = await Promise.all([
    showLibrary ? getLibrary() : Promise.resolve([]),
    showLibrary ? getProgress(userId) : Promise.resolve(new Map()),
    comingUpForYou(email),
    // Staff previewing a course see it as its learner would: it is their Continue item.
    previewSlug ? Promise.resolve({ slug: previewSlug }) : runningLearnerCourse(userId),
  ]);

  let cont: ContinueItem | null = null; // the running course, if any
  const track = running ? program.tracks.find((t) => t.slug === running.slug) : undefined;
  if (running && track) {
    // A course homed in another program goes through switch-program, the same rule the old home used.
    const home = await resolveHomeProgramSlug(running.slug);
    const slug = encodeURIComponent(running.slug);
    cont = continueFromCourse(track, home && home !== program.slug ? `/dashboard/switch-program?track=${slug}` : null);
  }
  const started = startedOnly(progress);
  const inProgress = continueFromLibrary(series, started);
  // One flat catalog: topics in chip order, then the order series were added within a topic.
  const topicRank = (c: string) => (LIBRARY_TOPICS as readonly string[]).indexOf(c) + 1 || LIBRARY_TOPICS.length + 1;
  const items = [...series]
    .sort((a, b) => topicRank(a.category) - topicRank(b.category) || a.position - b.position)
    .map((s, i) => {
      const t = startTarget(s, progress);
      return { topic: s.category, node: <SeriesCard s={s} category={s.category} index={i} watched={watchedCount(s, progress)} href={t ? videoHref(s, t.video) : undefined} /> };
    });

  return (
    <div className="mx-auto w-full max-w-[64rem] pb-24 pt-6 sm:pt-8" style={EDGE_STYLE}>
      <p className={LABEL}>{firstName ? `Hi ${firstName}` : "Welcome"}</p>
      <h1 className="mt-2 font-display text-5xl font-black leading-none tracking-tight text-ink sm:text-6xl">Your learning</h1>

      <section aria-labelledby="home-continue" className="mt-6 border-[1.5px] border-ink bg-[var(--bcc-cream,#fffdf7)] p-5 sm:p-7">
        <h2 id="home-continue" className={LABEL}>Continue</h2>
        {cont && (
          <div className="mt-3 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 sm:flex-1">
              <p className="font-display text-3xl font-black leading-tight text-ink sm:text-4xl">{cont.title}</p>
              {cont.percent !== null && (
                <div className="mt-4 h-2 w-full max-w-md border border-ink" role="progressbar" aria-valuenow={cont.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
                  <div className="h-full bg-[var(--bcc-cobalt)]" style={{ width: `${cont.percent}%` }} />
                </div>
              )}
              <p className="mt-3 text-base text-ink-soft">{cont.where}</p>
            </div>
            <Link href={cont.href} className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 bg-[var(--bcc-cobalt)] px-6 text-base font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--bcc-cobalt)]">
              {cont.action}
              <ArrowRight size={18} weight="bold" aria-hidden="true" />
            </Link>
          </div>
        )}
        {inProgress.length > 0 && (
          <ul className={`${cont ? "mt-4 " : "mt-3 "}divide-y divide-ink/25 border-y border-ink/25`}>
            {inProgress.slice(0, SHOWN).map((i) => <ContinueRow key={i.href} item={i} />)}
            {inProgress.length > SHOWN && (
              <li>
                <details className="group">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm font-semibold text-ink underline underline-offset-4 marker:hidden [&::-webkit-details-marker]:hidden group-open:hidden">
                    Show all {inProgress.length}
                  </summary>
                  <ul className="divide-y divide-ink/25">
                    {inProgress.slice(SHOWN).map((i) => <ContinueRow key={i.href} item={i} />)}
                  </ul>
                </details>
              </li>
            )}
          </ul>
        )}
        {!cont && inProgress.length === 0 && (
          <p className="mt-3 max-w-xl text-lg text-ink">Nothing started yet. Begin anything below and it waits for you here.</p>
        )}
      </section>

      <section aria-labelledby="home-coming" className="mt-8 sm:mt-10">
        <h2 id="home-coming" className={LABEL}>Coming up for you</h2>
        {comingUp.length > 0 ? (
          <ul className="mt-2 border-b-[1.5px] border-ink">
            {comingUp.map((e) => (
              <li key={e.key} className="flex items-center gap-4 border-t border-ink/25 py-4 first:border-t-[1.5px] first:border-ink sm:gap-6">
                <div className="grid w-14 shrink-0 place-items-center border-[1.5px] border-ink py-1.5 text-center font-mono text-xs uppercase leading-tight sm:w-16">
                  <span>{e.month}</span>
                  <b className="font-display text-2xl leading-none sm:text-3xl">{e.day}</b>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-xl font-black leading-tight text-ink sm:text-2xl">{e.title}</p>
                  <p className="mt-0.5 text-sm text-ink-soft">{e.registered ? `${e.detail} · You are registered` : e.detail}</p>
                </div>
                <Link
                  href={e.href}
                  className={`inline-flex min-h-11 shrink-0 items-center justify-center px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--bcc-cobalt)] ${e.registered ? "border-[1.5px] border-ink text-ink" : "bg-ink text-white"}`}
                >
                  {e.action}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 max-w-xl text-lg text-ink">Nothing planned yet. New sessions are posted every week.</p>
        )}
      </section>

      {showLibrary && series.length > 0 && (
        <section aria-labelledby="home-all" className="mt-8 sm:mt-10">
          <h2 id="home-all" className={LABEL}>All series</h2>
          <TopicFilter items={items} />
        </section>
      )}
      {isStaff && <StaffRecordings />}
    </div>
  );
}
