"use client";

import { useState } from "react";
import { buttonClass } from "@/components/ui";
import { useOrigin } from "@/lib/use-origin";

export type CourseSurveyRow = {
  slug: string;
  name: string;
  surveyCount: number;
  loginRequired: boolean;
};

export function CourseSurveyLinks({ rows }: { rows: CourseSurveyRow[] }) {
  const [copied, setCopied] = useState<string | null>(null);
  const origin = useOrigin();

  const copy = (slug: string) => {
    navigator.clipboard.writeText(`${origin}/dashboard/track/${slug}`).then(() => {
      setCopied(slug);
      setTimeout(() => setCopied(null), 2000);
    });
  };

  if (rows.length === 0) {
    return <p className="panel p-4 text-sm text-ink-soft">No courses in this program yet.</p>;
  }

  return (
    <div className="divide-y divide-rule overflow-hidden panel">
      {rows.map((r) => (
        <div key={r.slug} className="flex items-center justify-between gap-4 px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink truncate">{r.name}</p>
            <p className="text-micro text-ink-faint">
              {r.surveyCount} {r.surveyCount === 1 ? "survey" : "surveys"}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {r.loginRequired && (
              <span className="text-micro font-medium uppercase tracking-wide text-ink-faint border border-rule px-1.5 py-0.5">
                Login required
              </span>
            )}
            <button type="button" onClick={() => copy(r.slug)} className={buttonClass("secondary", "sm")}>
              {copied === r.slug ? "Copied" : "Copy link"}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
