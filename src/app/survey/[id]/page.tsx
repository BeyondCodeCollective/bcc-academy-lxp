import { notFound, redirect } from "next/navigation";
import type { ComponentType } from "react";
import { headers } from "next/headers";
import { brandForHeaders, surveySiteName } from "@/lib/programs/brand";
import { getProgram, resolveHomeProgramSlug } from "@/lib/programs/server";
import { getJoinablePrograms, getHomeProgramForTrack } from "@/lib/programs";
import { createClient, createServiceClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { collapseCompanionSlugs } from "@/lib/enrollment";
import { enrolledLearnerSurveyPath } from "@/lib/surveys/enrolled-redirect";
import { PLATFORM_PUBLIC_SURVEYS } from "@/lib/surveys/platform";
import { TextScaleToggle } from "@/components/text-scale-toggle";
import { ReadAloudButton } from "@/components/read-aloud-button";
import { PublicNetworkPlusSurvey } from "./public-network-plus-survey";
import { PublicWorkshopSurvey } from "./public-workshop-survey";
import { PublicLearnerIntake } from "./public-learner-intake";
import { PublicPreSurvey } from "./public-pre-survey";
import { PublicPostSurvey } from "./public-post-survey";
import { PublicImpactSurvey } from "./public-impact-survey";
import { PublicCyberdeckPre } from "./public-cyberdeck-pre";
import { PublicCyberdeckPost } from "./public-cyberdeck-post";
import { PublicBgcParticipantSurvey } from "./public-bgc-participant-survey";
import { PublicFieldReadyLab } from "./public-field-ready-lab";

// Public survey route. Outside /dashboard/* so the proxy/middleware does not
// gate it — anyone who lands on catalyst.bccacademy.io/survey/network-plus-post
// can fill it out without logging in.
//
// Survey config is resolved from the current program first, then falls back to
// platform-level public surveys (defined in src/lib/surveys/platform.ts).
//
// Adding a new public survey: register its component in SURVEY_COMPONENTS
// below. If it's program-specific, add its config to the program file. If it's
// platform-wide, add its config to PLATFORM_PUBLIC_SURVEYS.

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const titles: Record<string, string> = {
    "bcc-learner-intake": "Learner Intake Survey",
    "bcc-workshop": "Workshop Feedback",
    "network-plus-post": "CompTIA Network+ End-of-Cohort Survey",
    "pre-survey-spring-2026": "Pre-Program Survey",
    "post-survey-spring-2026": "Post-Program Survey",
    "ai-impact-survey-2026": "Program Impact Survey",
    "ai-fundamentals-post-2026": "Post-Program Survey",
    "cyberdeck-pre": "Cyberdeck Series — Pre-Program Survey",
    "cyberdeck-post": "Cyberdeck Series — Post-Program Survey",
    "bgc-participant-2026": "Black Girls Code 2026 Participant Survey",
    "field-ready-lab": "Field Ready Lab Session Feedback",
  };
  const title = titles[SURVEY_ALIASES[id] ?? id] ?? "Survey";
  // Brand the tab and link preview by the host, and by the survey itself on an
  // unscoped host, so a BGC survey never reads "BCC Academy".
  const hostBrand = brandForHeaders(await headers());
  const siteName = surveySiteName(hostBrand, SURVEY_ALIASES[id] ?? id);
  return {
    title: `${title} · ${siteName}`,
    description: `Complete the ${title.toLowerCase()} for ${siteName}.`,
    openGraph: { title: `${title} · ${siteName}`, description: `Complete the ${title.toLowerCase()}.` },
  };
}

type SurveyProps = { surveyId: string; programSlug: string };

const SURVEY_COMPONENTS: Record<string, ComponentType<SurveyProps>> = {
  "network-plus-post": PublicNetworkPlusSurvey,
  "bcc-workshop": PublicWorkshopSurvey,
  "bcc-learner-intake": PublicLearnerIntake,
  "pre-survey-spring-2026": PublicPreSurvey,
  "post-survey-spring-2026": PublicPostSurvey,
  "ai-impact-survey-2026": PublicImpactSurvey,
  "ai-fundamentals-post-2026": PublicImpactSurvey,
  "cyberdeck-pre": PublicCyberdeckPre,
  "cyberdeck-post": PublicCyberdeckPost,
  "bgc-participant-2026": PublicBgcParticipantSurvey,
  "field-ready-lab": PublicFieldReadyLab,
};

// post-survey-spring-2026 is retired: it's no longer assigned to a program, so
// its config no longer resolves and the shared link would 404. Send it to the
// instrument that replaced it rather than breaking a URL already in the wild.
const RETIRED_SURVEY_REDIRECTS: Record<string, string> = {
  "post-survey-spring-2026": "ai-impact-survey-2026",
  // Renamed to Field Ready Lab (#1389/#1390); staff still share the old link.
  "beyond-the-music": "field-ready-lab",
};

// Surveys that MOVED to the authenticated route. #870 shipped the Security+
// midpoint with a public form; #872 consolidated it to one authenticated
// version — correct, since every respondent is an enrolled learner and the
// answer should save against their account rather than re-ask their name. But
// links copied in between now 404, which is what staff hit when they shared it.
// Send them to the real page instead of a dead end; the login gate there
// returns them to the survey afterwards.
// Friendly URLs for surveys whose ID reads wrong in a shared link. The page
// renders the canonical survey and saves under its ID, so responses stay in
// one place. pre-survey-spring-2026 is still the live AI Fundamentals
// pre-survey every cohort takes; "Spring" in the link confused Fall staff.
const SURVEY_ALIASES: Record<string, string> = {
  "ai-fundamentals": "pre-survey-spring-2026",
};

const MOVED_TO_AUTHENTICATED: Record<string, string> = {
  "security-plus-midpoint": "/dashboard/survey/security-plus-midpoint",
  "security-plus-post": "/dashboard/survey/security-plus-post",
  // MASS answers are tied to the learner's account; the login gate returns them here.
  "mass-fall-2026-post": "/dashboard/survey/mass-fall-2026-post",
  "mass-sept-2026-post": "/dashboard/survey/mass-sept-2026-post",
};

export default async function PublicSurveyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: rawId } = await params;
  const id = SURVEY_ALIASES[rawId] ?? rawId;
  const replacement = RETIRED_SURVEY_REDIRECTS[id];
  if (replacement) redirect(`/survey/${replacement}`);
  const authRoute = MOVED_TO_AUTHENTICATED[id];
  if (authRoute) redirect(authRoute);
  const program = await getProgram();

  // A signed-in enrolled learner answers on the authenticated route, for every
  // survey their enrollment covers: it keeps the response on their account and
  // cohort instead of re-asking name and email.
  if (isSupabaseConfigured()) {
    const { data: verified } = await (await createClient()).auth.getClaims();
    const userId = verified?.claims.sub;
    if (userId) {
      const { data: rows } = await createServiceClient()
        .from("student_tracks")
        .select("track_slug")
        .eq("student_id", userId);
      const trackSlugs = collapseCompanionSlugs(
        (rows ?? []).map((r) => r.track_slug as string),
        program.tracks,
      );
      const homes = new Set<string>();
      for (const t of trackSlugs) {
        const h = getHomeProgramForTrack(t)?.slug ?? (await resolveHomeProgramSlug(t));
        if (h) homes.add(h);
      }
      const path = enrolledLearnerSurveyPath(id, homes, trackSlugs);
      if (path) redirect(path);
    }
  }

  // Resolve from the current program first, then ANY program (so a Catalyst
  // survey link still works on the marketing apex / a different program
  // context), then platform-wide public surveys.
  const survey =
    (program.surveys ?? []).find((s) => s.id === id) ??
    getJoinablePrograms()
      .flatMap((p) => p.surveys ?? [])
      .find((s) => s.id === id) ??
    PLATFORM_PUBLIC_SURVEYS[id];

  if (!survey) notFound();

  const SurveyComponent = SURVEY_COMPONENTS[id];
  if (!SurveyComponent) notFound();

  return (
    <main className="min-h-screen bg-neutral-50">
      <div className="mx-auto flex w-full max-w-2xl items-center justify-end gap-2 px-5 pt-4">
        <ReadAloudButton label="Read aloud" />
        <TextScaleToggle />
      </div>
      <div className="mx-auto w-full max-w-2xl px-5 pt-6 pb-6">
        <p className="text-xs font-medium tracking-wide text-primary uppercase">
          {survey.organization ?? program.organization}
        </p>
        <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">
          {survey.title}
        </h1>
        <p className="mt-2 text-sm text-ink">{survey.description}</p>
      </div>
      <SurveyComponent surveyId={survey.id} programSlug={program.slug} />
    </main>
  );
}
