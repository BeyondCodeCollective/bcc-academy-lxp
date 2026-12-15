import { notFound, redirect } from "next/navigation";
import { getLandingPage } from "@/lib/landing-pages";
import Link from "next/link";
import { getJoinablePrograms, getProgramBySlug, getTrackBySlug, getHomeProgramForTrack } from "@/lib/programs";
import type { ProgramConfig } from "@/lib/programs";
import { fetchDynamicProgram, getProgramWithOverrides, resolveHomeProgramSlug } from "@/lib/programs/server";
import { getHostBrandSlugs } from "@/lib/programs/brand-server";
import { JoinForm } from "./join-form";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { brandForHeaders, orgForProgram } from "@/lib/programs/brand";
import { createServiceClient } from "@/lib/supabase/server";
import { siteMetaFor } from "@/lib/site-meta";


export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const program = getJoinablePrograms().find((p) => p.slug === slug);
  const name = program?.name ?? slug;
  const site = siteMetaFor(brandForHeaders(await headers())).siteName;
  return {
    title: `Join ${name} — ${site}`,
    description: `Enroll in ${name} at ${site}. Start your learning journey today.`,
    openGraph: { title: `Join ${name}`, description: `Enroll in ${name} at ${site}.` },
  };
}

// Deploy the join page (and its server actions) to both Frankfurt and
// US-East. Vercel routes each request to the nearest region, so users in
// Europe hit a Frankfurt function instead of crossing the Atlantic to
// IAD. Supabase still lives in the US, so the function→DB hop is still
// transatlantic, but we drop the user→function leg (~120ms RTT for an
// EU user) which is the biggest chunk of the slow-signup report from
// Portugal. Auto-falls back to a single region on Hobby plans.
export const preferredRegion = ["fra1", "iad1"];

export function generateStaticParams() {
  return getJoinablePrograms().map((p) => ({ slug: p.slug }));
}

export default async function JoinPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ track?: string }>;
}) {
  const { slug } = await params;
  const { track: trackParam } = await searchParams;
  // Brand host: a program owned by the other brand 404s, so its existence is not revealed.
  const brandSlugs = await getHostBrandSlugs();
  const outOfBrand = (programSlug: string | undefined) =>
    brandSlugs !== null && !!programSlug && !brandSlugs.has(programSlug);

  // Course short links: /join/<course-slug> forwards to the owning program's
  // join page with ?track= — a clean URL for emails and flyers
  // (bccacademy.io/join/home-for-summer beats /join/catalyst?track=…, which
  // Gmail's link-wrapping makes look like soup). Only when the slug isn't
  // itself a program: program slugs keep their landing-page front door below.
  if (!trackParam) {
    const isTsProgram = getJoinablePrograms().some((p) => p.slug === slug);
    if (!isTsProgram && !(await fetchDynamicProgram(slug))) {
      const home = await resolveHomeProgramSlug(slug);
      if (outOfBrand(home ?? undefined)) notFound();
      if (home) redirect(`/join/${home}?track=${encodeURIComponent(slug)}`);
    }
  }

  const org = await orgForProgram(createServiceClient(), { slug });

  // The landing pages absorbed the join page: when this program has a
  // PUBLISHED landing page covering the requested track, that page is the
  // front door — old /join links, QR codes, and the org-creation success card
  // all funnel there. Programs without a published landing page (or a ?track=
  // the landing page doesn't cover) keep this page, so nothing breaks.
  if (outOfBrand(slug)) notFound();
  const landing = await getLandingPage(slug);
  if (landing && (!trackParam || landing.trackSlug === trackParam)) {
    redirect(`/bcc/${slug}`);
  }

  const tsSlugSet = new Set(getJoinablePrograms().map((p) => p.slug));
  let program: ProgramConfig;
  if (tsSlugSet.has(slug)) {
    // When a specific track is requested, fetch DB overrides too so builder-created
    // tracks (stored in track_overrides, not the TS config) are visible on the join page.
    program = trackParam
      ? await getProgramWithOverrides(slug)
      : getProgramBySlug(slug);
  } else {
    const dynamic = await fetchDynamicProgram(slug);
    if (!dynamic) notFound();
    program = dynamic;
  }
  const track = trackParam ? getTrackBySlug(program, trackParam) : undefined;
  const needsInvite = program.requireInviteLink === true && !track;
  // When a track is selected, label it with its home program (the original
  // config it lives in) rather than whichever program slug the visitor
  // hit. Catalyst spreads tracks from ATG/Forge/Upskill Bahamas, so
  // /join/catalyst?track=ai-literacy used to read "Join Track · Catalyst"
  // when "Upskill Bahamas" is the actual owner.
  const trackHomeProgram = track ? getHomeProgramForTrack(track.slug) : undefined;
  if (outOfBrand(trackHomeProgram?.slug)) notFound();
  const trackLabelProgram = trackHomeProgram ?? program;

  // Track-aware mode: when a real track is named, lead with what they're
  // actually signing up for instead of the generic program copy.
  const overviewCopy = track
    ? track.description ?? track.weeks[0]?.description ?? ""
    : "";

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#1a1a1a]">
      <header className="flex items-center px-8 py-6 md:px-12 md:py-8">
        <Link
          href="/"
          className="font-display text-sm font-bold uppercase tracking-tight text-white md:text-base"
        >
          BCC{" "}
          <span className="text-[#E5F701]">[</span>Academy
          <span className="text-[#E5F701]">]</span>
        </Link>
      </header>

      <div className="flex flex-1 items-center px-8 pb-12 md:px-12 lg:px-16">
        <div className="w-full max-w-5xl mx-auto">
          {track ? (
            <div className="grid gap-12 md:grid-cols-[1.1fr_1fr] md:items-start">
              {/* Track hero — left column */}
              <div>
                {/* whitespace-nowrap stops the closing bracket from
                   falling to a second line on narrow phones; tighter
                   tracking on mobile keeps the line fitting at 375px
                   without forcing horizontal scroll. */}
                <p className="mb-2 whitespace-nowrap text-[10px] font-mono uppercase tracking-[0.18em] text-[#E5F701] sm:text-xs sm:tracking-[0.3em]">
                  [ Join Track · {trackLabelProgram.name} ]
                </p>
                <h1 className="mb-3 text-3xl font-bold uppercase leading-[0.95] tracking-tight text-white md:text-5xl font-display">
                  {track.name}
                </h1>
                <p className="text-base text-white/60 md:text-lg">
                  {track.totalWeeks}-week track with {track.instructor}
                  {track.sessionsPerWeek > 1 ? ` · ${track.sessionsPerWeek}×/wk` : ""}
                </p>

                {overviewCopy && (
                  <p className="mt-5 text-[15px] leading-[1.6] text-white/80 max-w-[55ch]">
                    {overviewCopy}
                  </p>
                )}

                {/* Compact weeks preview */}
                {track.weekSummaries.length > 0 && (
                  <div className="mt-8">
                    <p className="mb-3 text-[10px] font-medium uppercase tracking-[0.18em] text-white/40">
                      What you&apos;ll cover
                    </p>
                    <ol className="divide-y divide-white/10 border-y border-white/10">
                      {track.weekSummaries.map((ws) => (
                        <li
                          key={ws.week}
                          className="flex items-center gap-3 py-2"
                        >
                          <span className="w-10 shrink-0 text-micro font-medium tabular-nums text-white/40">
                            Wk {ws.week}
                          </span>
                          <span className="flex-1 text-sm text-white/80">
                            {ws.topic}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

              </div>

              {/* Sign-up form — right column */}
              <div className="md:sticky md:top-8">
                <div className="bg-white/5 p-6 md:p-8 ring-1 ring-white/10">
                  <p className="mb-2 text-[10px] font-mono uppercase tracking-[0.3em] text-[#E5F701]">
                    [ Step 1 of 1 ]
                  </p>
                  <h2 className="mb-1 text-xl font-bold uppercase tracking-tight text-white font-display">
                    Claim your spot
                  </h2>
                  <p className="mb-6 text-sm text-white/60">
                    Enter your email — we&apos;ll send a sign-in link. No password needed.
                  </p>
                  <JoinForm
                    programSlug={slug}
                    trackSlug={trackParam ?? null}
                    trackName={track.name}
                    org={org}
                  />
                </div>
              </div>
            </div>
          ) : (
            // Generic program page (no track param) — kept for the
            // "invite required" pathway. With requireInviteLink: true, this
            // is what a prospect sees if they hit /join/catalyst with no track.
            <div className="max-w-xl">
              <p className="mb-2 text-xs font-mono uppercase tracking-[0.3em] text-[#E5F701]">
                [ Join Program ]
              </p>
              <h1 className="mb-2 text-3xl font-bold uppercase leading-[0.9] tracking-tight text-white md:text-5xl font-display">
                {program.name}
              </h1>
              <p className="mb-8 text-base text-white/60 md:text-lg">
                {program.tagline}
              </p>

              {needsInvite ? (
                <div className="space-y-6">
                  <div className="border border-white/10 bg-white/5 p-5">
                    <p className="text-sm leading-relaxed text-white/70">
                      {program.name} is invite-only. You should have received a
                      link from your program coordinator — it looks like:
                    </p>
                    <p className="mt-2 rounded bg-white/5 px-3 py-2 font-mono text-xs text-white/40">
                      bccacademy.io/join/{slug}?track=...
                    </p>
                    <p className="mt-3 text-sm text-white/60">
                      Don&apos;t have one? Reach out to your coordinator or sign
                      up at{" "}
                      <a
                        href="mailto:hello@wearebgc.org"
                        className="text-[#E5F701] hover:underline"
                      >
                        hello@wearebgc.org
                      </a>
                      .
                    </p>
                  </div>
                  <Link
                    href="/login"
                    className="text-sm text-white/40 transition-colors hover:text-white"
                  >
                    Already have an account? Sign in
                  </Link>
                </div>
              ) : (
                <JoinForm programSlug={slug} trackSlug={null} org={org} />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
