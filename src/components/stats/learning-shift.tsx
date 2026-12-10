// The "did it work" block for a program's Insights tab: how far confidence
// moved, per statement, before → now.
//
// This existed only on /dashboard/insights, which is super-admin gated — so the
// people running a program could see every survey response and never the one
// number the program is judged on. Beyond the Game's mid-program survey asks
// before and now in a single response, so it carries a real +0.84 shift that
// nobody running Beyond the Game could reach.
//
// Presentational; all values are props.

import type { OutcomesData } from "@/lib/analytics/outcomes";

export function LearningShift({ outcomes }: { outcomes: OutcomesData }) {
  const d = outcomes.avgDelta;
  // Below ±0.05 on a 1–5 scale is noise. "Rose +-0.03" is worse than saying
  // nothing moved.
  const headline =
    d >= 0.05
      ? `Confidence rose +${d.toFixed(2)} on average`
      : d <= -0.05
        ? `Confidence dipped ${d.toFixed(2)} on average`
        : "Confidence held about steady";

  return (
    <section className="space-y-4">
      <div>
        <p className="text-micro font-semibold uppercase tracking-[0.18em] text-ink-soft">
          What changed
        </p>
        <h2 className="mt-1 text-xl font-bold tracking-tight text-ink">{headline}</h2>
        {/* One string, not five interpolations across newlines — JSX ate the
            space and it rendered "3 learnersreporting". */}
        <p className="mt-1 text-sm text-ink-soft">
          {`Across ${outcomes.statementCount} ${
            outcomes.statementCount === 1 ? "measure" : "measures"
          } · ${outcomes.respondents} ${
            outcomes.respondents === 1 ? "learner" : "learners"
          } reporting before & after`}
        </p>
      </div>

      {/* Closed by default: the headline already says how it went, and each
          row carries its group's average change. Open one to see its measures. */}
      <div className="panel divide-y divide-rule overflow-hidden">
        {outcomes.groups.map((g) => {
          const mean = (f: (r: (typeof g.rows)[number]) => number) =>
            g.rows.reduce((t, r) => t + f(r), 0) / (g.rows.length || 1);
          const gd = mean((r) => r.delta);
          const pct = (v: number) => Math.max(0, Math.min(100, (v / g.scaleMax) * 100));
          const tone = (v: number) =>
            v > 0 ? "text-primary" : v < 0 ? "text-red-600" : "text-ink-faint";
          return (
            <details key={`${g.surveyId}-${g.label}`} className="group">
              <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-paper-tint focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary sm:px-5 [&::-webkit-details-marker]:hidden">
                <span
                  aria-hidden
                  className="text-ink-faint transition-transform group-open:rotate-90"
                >
                  ›
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{g.label}</span>
                  <span className="block truncate text-micro text-ink-faint">{g.surveyTitle}</span>
                </span>
                <span className="w-16 shrink-0 sm:w-32">
                  <Track before={pct(mean((r) => r.before))} now={pct(mean((r) => r.now))} />
                </span>
                <span className={`w-14 shrink-0 text-right text-sm font-semibold tabular-nums ${tone(gd)}`}>
                  {gd > 0 ? "+" : ""}
                  {gd.toFixed(2)}
                </span>
              </summary>

              <div className="border-t border-rule bg-paper-tint/40 px-4 py-3 sm:px-5">
                <ul className="space-y-2">
                  {[...g.rows]
                    // Biggest movers first: that's the story, and on a long
                    // statement list the tail is where nothing happened.
                    .sort((a, b) => b.delta - a.delta)
                    .map((r) => (
                      <li key={r.statement} className="flex items-center gap-3">
                        <span className="min-w-0 flex-1 text-sm text-ink">{r.statement}</span>
                        <span
                          className="hidden w-28 shrink-0 text-right text-micro text-ink-faint tabular-nums md:block"
                          title={`${g.beforeLabel} ${r.before.toFixed(2)} to ${g.nowLabel} ${r.now.toFixed(2)}`}
                        >
                          {r.before.toFixed(2)} → {r.now.toFixed(2)} ·{" "}
                          {r.beforeN != null && r.afterN != null && r.beforeN !== r.afterN
                            ? `n=${r.beforeN}/${r.afterN}`
                            : `n=${r.n}`}
                        </span>
                        <span className="w-16 shrink-0 sm:w-24">
                          <Track before={pct(r.before)} now={pct(r.now)} />
                        </span>
                        <span className={`w-12 shrink-0 text-right text-sm font-semibold tabular-nums ${tone(r.delta)}`}>
                          {r.delta > 0 ? "+" : ""}
                          {r.delta.toFixed(2)}
                        </span>
                      </li>
                    ))}
                </ul>
                <p className="mt-2 text-micro text-ink-faint">
                  {g.beforeLabel} to {g.nowLabel}, with sample size (n) per measure.
                </p>
                {g.isCrossSurvey && (
                  <p className="mt-1 text-micro text-ink-faint">
                    Cohort-level: compares pre-survey respondents to post-survey
                    respondents, not the same individuals paired.
                  </p>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}

// Before as a track, now as the fill: the gap between them IS the gain, so it
// reads without a legend.
function Track({ before, now }: { before: number; now: number }) {
  return (
    <span aria-hidden className="relative block h-1.5 w-full rounded-full bg-paper-tint">
      <span
        className="absolute inset-y-0 left-0 rounded-full bg-ink-faint/40"
        style={{ width: `${before}%` }}
      />
      <span
        className="absolute inset-y-0 left-0 rounded-full bg-primary"
        style={{ width: `${now}%`, opacity: 0.85 }}
      />
    </span>
  );
}
