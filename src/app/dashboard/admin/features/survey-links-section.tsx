"use client";

import { useState } from "react";
import { buttonClass } from "@/components/ui";
import { useOrigin } from "@/lib/use-origin";

// Each link lists the programs it belongs to; the page shows only the links for
// the program the admin is in.
const BCC = ["catalyst", "atg", "beyond-code-centers"];
const AI_FUNDAMENTALS = ["catalyst", "beyond-code-centers"];

const PUBLIC_SURVEY_LINKS = [
  { id: "bcc-learner-intake",        label: "BCC Learner Intake",                        path: "/survey/bcc-learner-intake",        programs: BCC },
  { id: "bcc-workshop",              label: "Workshop Feedback",                          path: "/survey/bcc-workshop",              programs: BCC },
  { id: "pre-survey-spring-2026",    label: "AI Fundamentals — Pre-Program Survey",       path: "/survey/ai-fundamentals",            programs: AI_FUNDAMENTALS },
  { id: "post-survey-spring-2026",   label: "AI Fundamentals — Post-Program Survey",      path: "/survey/post-survey-spring-2026",   programs: AI_FUNDAMENTALS },
  { id: "network-plus-post",         label: "CompTIA Network+ — End-of-Cohort Survey",    path: "/survey/network-plus-post",         programs: ["catalyst"] },
  { id: "security-plus-application", label: "CompTIA Security+ — Application",            path: "/apply/security-plus",              programs: ["catalyst"] },
  { id: "bgc-participant-2026",      label: "Black Girls Code 2026 Participant Survey",   path: "/survey/bgc-participant-2026",      programs: ["bgc"] },
];

export function SurveyLinksSection({
  programSlug,
  surveyConfigs,
}: {
  programSlug: string;
  surveyConfigs: { id: string; title: string }[];
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const origin = useOrigin();

  const copy = (path: string, id: string) => {
    const url = `${origin}${path}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopied(id);
      setTimeout(() => setCopied(null), 2000);
    });
  };

  const authLinks = [
    { id: "pathway-assessment", label: "Pathway Assessment", path: "/dashboard/assessment", auth: true },
    // Platform-level auth survey: not in program.surveys, so surveyConfigs
    // below won't surface it.
    ...(programSlug === "catalyst"
      ? [
          { id: "security-plus-midpoint", label: "CompTIA Security+ — Midpoint Check-In", path: "/dashboard/survey/security-plus-midpoint", auth: true },
          { id: "security-plus-post", label: "CompTIA Security+ — End-of-Cohort Survey", path: "/dashboard/survey/security-plus-post", auth: true },
          // MASS cohorts all live in Catalyst. Each has its own instrument, so the
          // label names the cohort (two share the same title in platform.ts).
          { id: "mass-sept-2026-pre", label: "MASS Sept 2026 Pre-Program Survey", path: "/dashboard/survey/mass-sept-2026-pre", auth: true },
          { id: "mass-sept-2026-post", label: "MASS Sept 2026 Post-Program Survey", path: "/dashboard/survey/mass-sept-2026-post", auth: true },
          { id: "mass-fall-2026-pre", label: "MASS Fall 2026 Pre-Program Survey", path: "/dashboard/survey/mass-fall-2026-pre", auth: true },
          { id: "mass-fall-2026-post", label: "MASS Fall 2026 Post-Program Survey", path: "/dashboard/survey/mass-fall-2026-post", auth: true },
        ]
      : []),
    ...surveyConfigs.map((s) => ({
      id: s.id,
      label: s.title,
      path: `/dashboard/survey/${s.id}`,
      auth: true,
    })),
  ];

  const allLinks = [
    ...PUBLIC_SURVEY_LINKS.filter((s) => s.programs.includes(programSlug)).map(
      ({ id, label, path }) => ({ id, label, path, auth: false }),
    ),
    ...authLinks,
  ];

  return (
    <div className="divide-y divide-rule overflow-hidden panel">
      {allLinks.map((s) => (
        <div key={s.id} className="flex items-center justify-between gap-4 px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink truncate">{s.label}</p>
            <p className="text-micro text-ink-faint font-mono truncate">
              {`${origin}${s.path}`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {s.auth ? (
              <span className="text-micro font-medium uppercase tracking-wide text-ink-faint border border-rule px-1.5 py-0.5">
                login required
              </span>
            ) : (
              <span className="text-micro font-medium uppercase tracking-wide text-ink-faint border border-rule px-1.5 py-0.5">
                no login
              </span>
            )}
            <a
              href={s.path}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open survey"
              className="inline-flex items-center justify-center border border-rule p-1.5 text-ink-faint hover:bg-paper-tint-soft hover:text-ink-soft transition-colors"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                <polyline points="15 3 21 3 21 9"/>
                <line x1="10" y1="14" x2="21" y2="3"/>
              </svg>
            </a>
            <button
              type="button"
              onClick={() => copy(s.path, s.id)}
              className={buttonClass("secondary", "sm")}
            >
              {copied === s.id ? "✓ Copied" : "Copy link"}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
