import type { ProgramConfig } from "./types";
import { additionalTracks } from "./additional-tracks";
import { CATALYST_LABS_POST_SURVEY } from "@/lib/surveys/catalyst-labs-post";

// Catalyst is its own program. Beyond the Game (slug `atg`), Beyond Code
// Centers, and Upskill Bahamas (Forte) are their OWN programs — their courses
// do NOT aggregate into Catalyst. Students are enrolled in specific tracks via
// invite links or admin assignment. The program-level config defines shared
// branding and surveys; the tracks carry their own schedule, content, and phase.

export const catalystConfig: ProgramConfig = {
  slug: "catalyst",
  name: "Catalyst",
  tagline: "Workforce development powered by Beyond Code Collective",
  domain: "bccacademy.io",
  logo: "/catalyst/logo.svg",
  logoLight: "/images/bcc/logos/bcc-horizontal-ink.svg",
  colors: {
    primary: "#1a1a1a",
    primaryHover: "#2a2a2a",
    accent: "#1D59FF",
    tagline: "#1D59FF",
  },
  defaultCohort: {
    name: "catalyst-cohort-1",
    displayName: "Catalyst — Cohort 1",
    startDate: "2026-03-24",
    totalWeeks: 10,
  },
  tracks: [
    // Catalyst's own tracks (Network+, Salesforce, …). Security+ lives as a DB
    // track_override. Beyond the Game's MASS/Tech+ and Beyond Code Centers' AI
    // tracks belong to those programs, not here.
    ...additionalTracks,
  ],
  surveys: [
    CATALYST_LABS_POST_SURVEY,
    {
      id: "pre-survey-spring-2026",
      title: "AI Fundamentals — Pre-Program Survey",
      description:
        "Help us understand your background and experience so we can better support you.",
      required: true,
      afterFirstSession: true,
      skipForPrograms: ["forte"],
      // This is Beyond Code Centers' AI Fundamentals survey, surfaced here
      // because Catalyst aggregates that program's courses. Naming the program
      // it belongs to is the whole rule: the old skip list named four unrelated
      // courses and had to be extended for every new one — it missed MASS, so a
      // MASS Wraparound learner under Beyond the Game was served an "AI
      // Fundamentals" pre-survey and answered it.
      appliesToPrograms: ["beyond-code-centers"],
      // Catalyst Labs teaches AI Fundamentals under Catalyst, so its learners
      // need this same instrument — they were being offered no pre-survey at
      // all while a cross-enrolled learner's MASS answer hung a MASS row on
      // their Surveys tab. Named as a course rather than adding "catalyst" to
      // the program list, which would hand it to Security+, MASS and HFS too.
      appliesToTracks: ["catalyst-labs", "catalyst-labs-oct14", "catalyst-labs-nov19", "catalyst-labs-dec8"],
      // comptia-security learners take the pre-survey as an item inside their
      // acceptance checklist, so it must not force-redirect them away from that
      // checklist on login. (Catalyst-home, so the allowlist already excludes
      // it — kept explicit because the reason is a different one.)
      skipForTracks: ["comptia-security"],
      organization: "Beyond Code Centers",
    },
    {
      // Replaces hfs-pre-survey (never wired to its questions — see the
      // survey-wizard router). One sitting, every rating asked BEFORE the week
      // and RIGHT NOW, per the program doc's retrospective design.
      id: "hfs-impact-survey",
      title: "Home for the Summer — How Did We Do?",
      description:
        "Workplace readiness, before and after. About 8 minutes. This is not a test — we want to know what shifted, what you gained, and what we can do better.",
      required: true,
      // Course-scoped: HFS shares Catalyst with MASS, Security+, and the
      // hangout — only HFS learners should ever see this.
      appliesToTracks: ["home-for-summer"],
      organization: "Beyond Code Collective",
    },
    {
      // Replaces post-survey-spring-2026. That one only yielded an outcome if
      // the same cohort sat down twice — 9 of 9 took the pre-survey and 1 of 9
      // the post — so it asks before AND now in a single sitting instead.
      id: "ai-impact-survey-2026",
      title: "AI Fundamentals — Program Impact Survey",
      description:
        "You made it — how far you've come, in your own words. One sitting, about 5 minutes.",
      required: false,
      // Same targeting as the pre-survey: it's an AI Fundamentals survey, so it
      // goes to AI Fundamentals learners — not to whoever hasn't been added to
      // an exclusion list yet.
      appliesToPrograms: ["beyond-code-centers"],
      organization: "Beyond Code Centers",
    },
  ],
  resourcesEnabled: false,
  requireInviteLink: true,
  coppa: { required: false },
  seo: {
    title: "Catalyst — Beyond Code Collective",
    description:
      "Workforce development powered by Beyond Code Collective. AI skills, tech careers, and professional development.",
    ogTitle: "Catalyst — Beyond Code Collective",
    ogDescription:
      "Workforce development powered by Beyond Code Collective.",
  },
  organization: "Beyond Code Collective",
};
