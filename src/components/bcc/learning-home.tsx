import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { getProgram, resolveHomeProgramSlug } from "@/lib/programs/server";
import { runningLearnerCourse } from "@/lib/auth/learner-first";
import { canSeeLibrary } from "@/lib/library/access";
import { getLibrary, getProgress } from "@/lib/library/data";
import { SeriesCard } from "@/components/library/series-card";
import { comingUpForYou, continueFromCourse, continueFromLibrary, startedOnly, startSomethingNew, type ContinueItem } from "@/lib/learning-home/data";

// "Your learning": where the logo and sign-in always land on BCC hosts. Three plain sections,
// each with a calm empty state: Continue, Coming up for you, Start something new. It sits in the
// dashboard's one centered column; the padding below matches the header so the left edge never moves.
const EDGE_STYLE = { paddingInline: "clamp(16px, 2.8vw, 40px)" } as const;
const LABEL = "font-mono text-xs uppercase tracking-[0.12em] text-ink-faint";

export async function LearningHome({ userId, email, firstName, previewSlug = null }: { userId: string; email: string | null; firstName: string; previewSlug?: string | null }) {
  const program = await getProgram();
  const showLibrary = await canSeeLibrary();
  const [series, progress, comingUp, running] = await Promise.all([
    showLibrary ? getLibrary() : Promise.resolve([]),
    showLibrary ? getProgress(userId) : Promise.resolve(new Map()),
    comingUpForYou(email),
    // Staff previewing a course see it as its learner would: it is their Continue item.
    previewSlug ? Promise.resolve({ slug: previewSlug }) : runningLearnerCourse(userId),
  ]);

  let cont: ContinueItem | null = null;
  const track = running ? program.tracks.find((t) => t.slug === running.slug) : undefined;
  if (running && track) {
    // A course homed in another program goes through switch-program, the same rule the old home used.
    const home = await resolveHomeProgramSlug(running.slug);
    const slug = encodeURIComponent(running.slug);
    cont = continueFromCourse(track, home && home !== program.slug ? `/dashboard/switch-program?track=${slug}` : null);
  }
  const started = startedOnly(progress);
  const fromLibrary = continueFromLibrary(series, started);
  cont ??= fromLibrary;
  const skipId = cont === fromLibrary && fromLibrary ? (series.find((s) => fromLibrary.href.startsWith(`/library/${s.slug}`))?.id ?? null) : null;
  const fresh = startSomethingNew(series, started, skipId);

  return (
    <div className="mx-auto w-full max-w-[64rem] pb-28 pt-8 sm:pt-12" style={EDGE_STYLE}>
      <p className={LABEL}>{firstName ? `Hi ${firstName}` : "Welcome"}</p>
      <h1 className="mt-2 font-display text-5xl font-black leading-none tracking-tight text-ink sm:text-6xl">Your learning</h1>

      <section aria-labelledby="home-continue" className="mt-8 border-[1.5px] border-ink bg-[var(--bcc-cream,#fffdf7)] p-5 sm:p-7">
        <h2 id="home-continue" className={LABEL}>Continue</h2>
        {cont ? (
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
        ) : (
          <p className="mt-3 max-w-xl text-lg text-ink">Nothing started yet. Begin anything below and it waits for you here.</p>
        )}
      </section>

      <section aria-labelledby="home-coming" className="mt-10 sm:mt-12">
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

      {showLibrary && (
        <section aria-labelledby="home-new" className="mt-10 sm:mt-12">
          <h2 id="home-new" className={LABEL}>Start something new</h2>
          {fresh.length > 0 ? (
            <ul data-bcc-board data-library-board className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {fresh.map((s, i) => (
                <SeriesCard key={s.id} s={s} index={i} watched={0} />
              ))}
            </ul>
          ) : (
            <p className="mt-3 max-w-xl text-lg text-ink">You have started every series we have so far. New ones are on the way.</p>
          )}
        </section>
      )}
    </div>
  );
}
