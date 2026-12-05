import type { SupabaseClient } from "@supabase/supabase-js";

export type ChecklistItemKind = "survey" | "agreement";

export type ChecklistItem = {
  id: string;
  label: string;
  description: string;
  /** survey_responses.survey_type that marks this item complete. Anything the
   *  learner already completed under this type auto-checks — no double work. */
  surveyType: string;
  kind: ChecklistItemKind;
  /** Where a survey item is completed (the agreement opens an in-page modal). */
  href?: string;
};

/** Per-cohort details of the participation agreement the checklist collects. */
export type AgreementConfig = {
  /** Stamped on the signed row so a re-worded document stays distinguishable. */
  version: string;
  /** Section 1's first bullet — duration and weekly load differ per course. */
  timeCommitment: string;
  /**
   * Also collect the BCC Release of Liability and Media Release as checkbox
   * acknowledgments inside the agreement (see lib/onboarding/releases.ts).
   */
  requireReleases?: boolean;
};

export type TrackOnboarding = {
  trackSlug: string;
  /** Cohort label recorded with the signed agreement. */
  cohort: string;
  title: string;
  intro: string;
  agreement: AgreementConfig;
  /** Eyebrow above the title. Defaults to the acceptance framing. */
  eyebrow?: string;
  /** Closing line under the list. Defaults to the acceptance framing. */
  footnote?: string;
  /** Headline on the all-done screen. Defaults to the acceptance framing. */
  completeTitle?: string;
  /** What happens next, under the complete title. Defaults to "we will reach out". */
  completeBody?: string;
  items: ChecklistItem[];
  /**
   * Paused: the checklist still EXISTS — admin Agreements reads it to know
   * which survey_type holds each cohort's signatures — but it no longer gates
   * learners. Set back to false to start enforcing it again for the next
   * intake. See getEnforcedOnboardingChecklist.
   */
  paused?: boolean;
  /**
   * Don't hold a learner who is also enrolled in a course that has already
   * started. The hold confines the whole dashboard, so without this a learner
   * mid-way through one cohort would lose it while a later cohort's checklist
   * waits on its start date. See heldChecklistTrackSlug.
   */
  exemptIfInStartedCourse?: boolean;
};

// Reusable per-track acceptance checklists. Add a track slug here to gate it
// behind a checklist of acceptance materials. Each item's `surveyType` is the
// EXISTING survey_responses.survey_type, so prior completions (intake,
// pre-survey) auto-check on first visit.
const CHECKLISTS: Record<string, TrackOnboarding> = {
  "comptia-security": {
    trackSlug: "comptia-security",
    // Paused 2026-07-09, before the Jul 13 start: all 15 learners had already
    // completed intake, agreement and pre-survey, so the gate only trapped
    // accounts enrolled after the fact. The definition stays so the admin
    // Agreements page can still surface the 15 signatures. Flip to false to
    // enforce it again for the next intake.
    paused: true,
    cohort: "Catalyst Cybersecurity Cohort",
    agreement: {
      version: "cyber-final-v1",
      timeCommitment:
        "The program runs approximately 12 weeks, with an estimated 6–8 hours per week which includes instructor-led technology sessions, coursework, coaching, and community.",
    },
    title: "Complete your acceptance materials",
    intro:
      "Congratulations — you've been accepted into the Catalyst Cybersecurity Cohort. Finish these three steps to lock in your spot. Anything you've already completed is checked off for you.",
    items: [
      {
        id: "intake",
        label: "Learner Intake Form",
        description: "A few quick questions so we know who we're serving.",
        surveyType: "bcc-learner-intake",
        kind: "survey",
        href: "/dashboard/survey/bcc-learner-intake",
      },
      {
        id: "agreement",
        label: "Participation Agreement",
        description: "Review and sign your commitment to the program expectations.",
        surveyType: "comptia-security-agreement",
        kind: "agreement",
      },
      {
        id: "presurvey",
        label: "Pre-Survey",
        description: "Help us understand your background so we can support you.",
        surveyType: "comptia-security-pre",
        kind: "survey",
        href: "/dashboard/survey/comptia-security-pre",
      },
    ],
  },
  "mass-fall-2026": {
    trackSlug: "mass-fall-2026",
    cohort: "MASS Coaching Cohort — Fall 2026",
    agreement: {
      version: "mass-fall-2026-v1",
      // Eight weeks at 1–2 hours, per the MASS program doc — not the
      // Security+ 12-week/6–8-hour commitment the document was first written for.
      timeCommitment:
        "The program runs approximately 8 weeks, with an estimated 1–2 hours per week which includes instructor-led sessions, coursework, and coaching.",
      // The Media/Risk acknowledgment the team collects on paper, folded into
      // the agreement rather than added as a fourth checklist step.
      requireReleases: true,
    },
    title: "Complete your pre-program materials",
    // These 12 are already enrolled, not awaiting acceptance — the Security+
    // "You're accepted / your acceptance is contingent" framing would be wrong.
    eyebrow: "Welcome to MASS",
    footnote:
      "All three are due by 3pm ET on Friday, August 28. Anything you’ve already done is checked off automatically.",
    completeTitle: "Thank you for completing your pre-program materials.",
    intro:
      "Welcome to the MASS coaching cohort. Finish these three steps before the first session on Saturday, August 29 so we can finalize your enrollment. Anything you’ve already completed is checked off for you.",
    items: [
      {
        id: "intake",
        label: "Learner Intake Form",
        description: "A few quick questions so we know who we’re serving.",
        surveyType: "bcc-learner-intake",
        kind: "survey",
        href: "/dashboard/survey/bcc-learner-intake",
      },
      {
        id: "agreement",
        label: "Participation Agreement",
        description:
          "Review and sign your commitment to the program expectations, including the liability and media releases.",
        surveyType: "mass-fall-2026-agreement",
        kind: "agreement",
      },
      {
        id: "presurvey",
        label: "Pre-Program Survey",
        description:
          "About 10 minutes on mindset and soft skills, so we know where you’re starting from.",
        surveyType: "mass-fall-2026-pre",
        kind: "survey",
        href: "/dashboard/survey/mass-fall-2026-pre",
      },
    ],
  },
  // Cohort 2. The landing page moved to this track and 29 people signed up
  // against it before a checklist existed, so they reached the course with
  // nothing to sign. Same three items and the same instruments as Cohort 1,
  // under their own survey_types so the cohorts' responses stay separable.
  "mass-sept-2026": {
    trackSlug: "mass-sept-2026",
    cohort: "MASS Coaching Cohort — Cohort 2 (Sept 2026)",
    agreement: {
      version: "mass-sept-2026-v1",
      timeCommitment:
        "The program runs approximately 8 weeks, with an estimated 1–2 hours per week which includes instructor-led sessions, coursework, and coaching.",
      requireReleases: true,
    },
    title: "Complete your pre-program materials",
    eyebrow: "Welcome to MASS",
    footnote:
      "All three are due by 3pm ET on Friday, September 25. Anything you’ve already done is checked off automatically.",
    completeTitle: "Thank you for completing your pre-program materials.",
    intro:
      "Welcome to the MASS coaching cohort. Finish these three steps before the first session on Saturday, September 26 so we can finalize your enrollment. Anything you’ve already completed is checked off for you.",
    items: [
      {
        id: "intake",
        label: "Learner Intake Form",
        description: "A few quick questions so we know who we’re serving.",
        surveyType: "bcc-learner-intake",
        kind: "survey",
        href: "/dashboard/survey/bcc-learner-intake",
      },
      {
        id: "agreement",
        label: "Participation Agreement",
        description:
          "Review and sign your commitment to the program expectations, including the liability and media releases.",
        surveyType: "mass-sept-2026-agreement",
        kind: "agreement",
      },
      {
        id: "presurvey",
        label: "Pre-Program Survey",
        description:
          "About 10 minutes on mindset and soft skills, so we know where you’re starting from.",
        surveyType: "mass-sept-2026-pre",
        kind: "survey",
        href: "/dashboard/survey/mass-sept-2026-pre",
      },
    ],
  },
  // Catalyst Labs: AI Fundamentals, Nov 19 session. Intake and pre-survey only:
  // the course is a single 90-minute session, so there is no weekly commitment
  // to sign. The agreement config is required by the type; it has no item.
  // Earlier Labs cohorts (catalyst-labs, -oct14) are already running and are
  // deliberately not gated. Several Nov 19 learners are in those, hence the
  // started-course exemption.
  "catalyst-labs-nov19": {
    trackSlug: "catalyst-labs-nov19",
    cohort: "Catalyst Labs — AI Fundamentals (Nov 19)",
    exemptIfInStartedCourse: true,
    agreement: {
      version: "catalyst-labs-nov19-v1",
      timeCommitment: "The course is a single 90-minute live session.",
    },
    title: "Complete your pre-session materials",
    eyebrow: "Welcome to Catalyst Labs",
    footnote: "Anything you’ve already done is checked off automatically.",
    completeTitle: "Thank you for completing your pre-session materials.",
    intro:
      "Welcome to Catalyst Labs. Finish these two steps before AI Fundamentals on Thursday, November 19. Anything you’ve already completed is checked off automatically.",
    items: [
      {
        id: "intake",
        label: "Learner Intake Form",
        description: "A few quick questions so we know who we’re serving.",
        surveyType: "bcc-learner-intake",
        kind: "survey",
        href: "/dashboard/survey/bcc-learner-intake",
      },
      {
        id: "presurvey",
        label: "Pre-Program Survey",
        description: "A few minutes on your background with AI, so we can meet you where you are.",
        surveyType: "pre-survey-spring-2026",
        kind: "survey",
        href: "/dashboard/survey/pre-survey-spring-2026",
      },
    ],
  },
  // Catalyst Labs: AI Fundamentals, Dec 8 session. Same intake and pre-survey
  // as Nov 19; Nov 19 learners who come back are exempt as started-course.
  "catalyst-labs-dec8": {
    trackSlug: "catalyst-labs-dec8",
    cohort: "Catalyst Labs — AI Fundamentals (Dec 8)",
    exemptIfInStartedCourse: true,
    agreement: {
      version: "catalyst-labs-dec8-v1",
      timeCommitment: "The course is a single 90-minute live session.",
    },
    title: "Complete your pre-session materials",
    eyebrow: "Welcome to Catalyst Labs",
    footnote: "Anything you’ve already done is checked off automatically.",
    completeTitle: "Thank you for completing your pre-session materials.",
    intro:
      "Welcome to Catalyst Labs. Finish these two steps before AI Fundamentals on Tuesday, December 8. Anything you’ve already completed is checked off automatically.",
    items: [
      {
        id: "intake",
        label: "Learner Intake Form",
        description: "A few quick questions so we know who we’re serving.",
        surveyType: "bcc-learner-intake",
        kind: "survey",
        href: "/dashboard/survey/bcc-learner-intake",
      },
      {
        id: "presurvey",
        label: "Pre-Program Survey",
        description: "A few minutes on your background with AI, so we can meet you where you are.",
        surveyType: "pre-survey-spring-2026",
        kind: "survey",
        href: "/dashboard/survey/pre-survey-spring-2026",
      },
    ],
  },
  // Field Ready staff pilot, starts Nov 9. Pre-survey only: no intake, and no
  // started-course exemption (staff are not in other cohorts).
  "field-ready-staff-cohort": {
    trackSlug: "field-ready-staff-cohort",
    cohort: "Field Ready Staff Pilot",
    agreement: {
      version: "field-ready-staff-cohort-v1",
      timeCommitment: "The pilot runs 5 weeks.",
    },
    title: "Complete your pre-program survey",
    eyebrow: "Welcome to Field Ready",
    footnote: "Anything you\u2019ve already done is checked off automatically.",
    completeTitle: "You're all set for Field Ready.",
    completeBody:
      "The pilot opens Monday, November 9. Log in that day and Week 1 will be right here, with the Join button for the live session. Live sessions are Mondays 12 to 1pm ET and Thursdays 1 to 2pm ET.",
    intro:
      "Welcome to Field Ready. Finish this one step before the pilot starts on Monday, November 9. It takes about 6 minutes.",
    items: [
      {
        id: "presurvey",
        label: "Pre-Program Survey",
        description: "Where you are starting with AI, so we can see what the pilot changes.",
        surveyType: "field-ready-staff-pre",
        kind: "survey",
        href: "/dashboard/survey/field-ready-staff-pre",
      },
    ],
  },
};

/**
 * The checklist DEFINITION for a track, paused or not. Use this where you need
 * to know a cohort's agreement survey_type — e.g. admin Agreements — so a
 * paused checklist doesn't erase the signatures already collected under it.
 */
export function getOnboardingChecklist(trackSlug: string): TrackOnboarding | null {
  return CHECKLISTS[trackSlug] ?? null;
}

/**
 * The checklist that should GATE a learner, or null when paused. Use this on
 * every learner-facing surface: the dashboard layout confines a learner to an
 * incomplete checklist, and the track page renders it instead of the course.
 */
export function getEnforcedOnboardingChecklist(trackSlug: string): TrackOnboarding | null {
  const checklist = CHECKLISTS[trackSlug];
  return checklist && !checklist.paused ? checklist : null;
}

export type OnboardingStatus = {
  items: { id: string; completed: boolean }[];
  allComplete: boolean;
  agreementSigned: boolean;
};

// Marks each checklist item complete when a matching survey_type has a non-null
// completed_at. Pass any Supabase client with read access to survey_responses.
export async function getOnboardingStatus(
  svc: SupabaseClient,
  studentId: string,
  trackSlug: string,
): Promise<OnboardingStatus | null> {
  const checklist = getOnboardingChecklist(trackSlug);
  if (!checklist) return null;

  const types = checklist.items.map((i) => i.surveyType);
  const { data } = await svc
    .from("survey_responses")
    .select("survey_type, completed_at")
    .eq("student_id", studentId)
    .in("survey_type", types)
    .not("completed_at", "is", null);

  const done = new Set((data ?? []).map((r) => r.survey_type as string));
  const items = checklist.items.map((i) => ({ id: i.id, completed: done.has(i.surveyType) }));
  const agreement = checklist.items.find((i) => i.kind === "agreement");

  return {
    items,
    allComplete: items.every((i) => i.completed),
    agreementSigned: agreement ? done.has(agreement.surveyType) : true,
  };
}
