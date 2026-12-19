"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, DownloadSimple } from "@phosphor-icons/react";
import { completeStep, setStepChecked } from "@/lib/library/actions";
import { allChecked, firstOpenIndex, formatTime, toggleChecked } from "@/lib/library/steps";
import type { LibraryStep, StepProgress } from "@/lib/library/data";
import { usePlayerSeek } from "@/components/library/player";
import { StepCode } from "@/components/library/step-code";

// Companion panel for a video split into steps. Sits beside the video (or under it on a narrow
// window next to Xcode): the current step with its checklist first, then the chapter list.
// Ticks save as they are made; Next step stays locked until every box is ticked, and the server
// re-checks that before it marks the step done.

function Inline({ text }: { text: string }) {
  // `backticks` become inline code; everything else is plain text.
  return text.split(/(`[^`]+`)/g).map((part, i) =>
    part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
      <code key={i} className="bg-[var(--paper-tint)] px-1 font-mono text-[0.9em]">{part.slice(1, -1)}</code>
    ) : (
      part
    ),
  );
}

export function StepPanel({
  steps,
  progress,
  nextHref,
  nextLabel,
  codeHtml = {},
  signInHref,
}: {
  steps: LibraryStep[];
  progress: Record<string, StepProgress>;
  /** Where the last step's Next button goes: the next video, or back to the series. */
  nextHref: string;
  nextLabel: string;
  /** Server-highlighted code per step id. A step with code but no entry shows plain monospace. */
  codeHtml?: Record<string, string | null>;
  /** Set for signed-out visitors: ticks stay on the page and a link offers to save them. */
  signInHref?: string;
}) {
  const router = useRouter();
  const seek = usePlayerSeek();
  const [saved, setSaved] = useState(progress);
  const [index, setIndex] = useState(() => firstOpenIndex(steps, new Set(steps.filter((s) => progress[s.id]?.done).map((s) => s.id))));
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  // Saves for one step run in order, so a fast second tick cannot be overwritten by a slower first.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const step = steps[index];
  const checked = saved[step.id]?.checked ?? [];
  const unlocked = allChecked(step.checklist.length, checked);
  const last = index === steps.length - 1;
  const doneCount = steps.filter((s) => saved[s.id]?.done).length;

  function select(i: number) {
    setIndex(i);
    setError(null);
    seek(steps[i].start_seconds);
  }

  function tick(i: number, on: boolean) {
    const next = toggleChecked(checked, i, on, step.checklist.length);
    setSaved((p) => ({ ...p, [step.id]: { checked: next, done: p[step.id]?.done ?? false } }));
    setError(null);
    const id = step.id;
    if (signInHref) return;
    queue.current = queue.current.then(() => setStepChecked(id, next)).then((r) => {
      if (!r.ok) setError(r.error ?? "Could not save. Try again.");
    });
  }

  function advance() {
    setError(null);
    if (signInHref) {
      setSaved((p) => ({ ...p, [step.id]: { checked: p[step.id]?.checked ?? [], done: true } }));
      if (last) router.push(nextHref);
      else select(index + 1);
      return;
    }
    start(async () => {
      await queue.current;
      const r = await completeStep(step.id);
      if (!r.ok) return setError(r.error ?? "Could not save. Try again.");
      setSaved((p) => ({ ...p, [step.id]: { checked: p[step.id]?.checked ?? [], done: true } }));
      if (last) router.push(nextHref);
      else select(index + 1);
    });
  }

  return (
    <section aria-label="Steps" className="border border-ink bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-ink px-4 py-2">
        <h2 className="font-display text-xl font-black uppercase leading-none">Steps</h2>
        <p className="font-mono text-xs uppercase tracking-[0.08em] text-ink-faint">
          <span data-testid="steps-done">{doneCount}</span> of {steps.length} done
        </p>
      </div>

      <div className="px-4 py-3">
        <p className="font-mono text-xs uppercase tracking-[0.12em] text-ink-faint">
          Step {index + 1} of {steps.length} · from {formatTime(step.start_seconds)}
        </p>
        <h3 className="mt-1 text-lg font-bold leading-snug text-ink">{step.title}</h3>
        {step.body && <p className="mt-2 whitespace-pre-line text-base leading-relaxed text-ink"><Inline text={step.body} /></p>}

        {step.checklist.length > 0 && (
          <fieldset className="mt-2">
            <legend className="sr-only">Checklist for {step.title}</legend>
            <ul className="grid gap-0.5">
              {step.checklist.map((item, i) => {
                const on = checked.includes(i);
                return (
                  <li key={`${step.id}-${i}`}>
                    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={(e) => tick(i, e.target.checked)}
                        className="peer sr-only"
                      />
                      <span aria-hidden="true" className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center border-[1.5px] border-ink bg-white text-white peer-checked:border-[var(--primary)] peer-checked:bg-[var(--primary)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--primary)]">
                        {on && <Check size={14} weight="bold" />}
                      </span>
                      <span className={`text-base leading-snug ${on ? "text-ink-faint line-through decoration-[var(--rule)]" : "text-ink"}`}><Inline text={item} /></span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}

        <div className="mt-3 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 [&>*]:min-w-0">
          {step.code && <StepCode key={step.id} id={step.id} code={step.code} html={codeHtml[step.id] ?? null} />}
          <button
            type="button"
            onClick={advance}
            disabled={!unlocked || busy}
            className="inline-flex min-h-11 items-center justify-center gap-2 bg-ink px-5 font-mono text-sm uppercase tracking-[0.04em] text-white hover:bg-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] disabled:cursor-not-allowed disabled:bg-[var(--paper-tint)] disabled:text-ink-faint"
          >
            {last ? nextLabel : "Next step"}
            <ArrowRight size={16} weight="bold" aria-hidden="true" />
          </button>
          {!unlocked && <p className="text-center text-sm text-ink-faint">Tick every box to unlock the next step.</p>}
          {signInHref && (
            <p className="text-center text-sm text-ink-faint">
              <Link href={signInHref} className="font-semibold text-ink underline underline-offset-2 hover:text-[var(--primary)]">Sign in to save your progress</Link>
            </p>
          )}
          {error && <p role="alert" className="text-center text-sm font-semibold text-[var(--bcc-error,#b42318)]">{error}</p>}
          {step.code_url && (
            <a
              href={step.code_url}
              download
              className="inline-flex min-h-11 items-center justify-center gap-2 border border-ink px-5 font-mono text-sm uppercase tracking-[0.04em] hover:bg-ink hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
            >
              <DownloadSimple size={16} weight="bold" aria-hidden="true" />
              Catch me up
            </a>
          )}
        </div>
      </div>

      <ol aria-label="All steps" className="border-t border-[var(--rule)]">
        {steps.map((s, i) => {
          const done = saved[s.id]?.done === true;
          const now = i === index;
          return (
            <li key={s.id} className="border-b border-[var(--rule)] last:border-b-0">
              <button
                type="button"
                onClick={() => select(i)}
                aria-current={now ? "step" : undefined}
                className={`grid min-h-11 w-full grid-cols-[1.5rem_1fr_auto] items-center gap-3 px-4 py-2 text-left text-sm hover:bg-[var(--paper-tint)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--primary)] ${now ? "font-bold" : ""}`}
              >
                <span aria-hidden="true" className={`grid h-6 w-6 place-items-center rounded-full border-[1.5px] font-mono text-micro ${done ? "border-[var(--primary)] bg-[var(--primary)] text-white" : now ? "border-ink bg-ink text-white" : "border-[var(--rule)] text-ink-faint"}`}>
                  {done ? <Check size={12} weight="bold" /> : i + 1}
                </span>
                <span className="min-w-0">
                  {s.title}
                  {done && <span className="sr-only"> (done)</span>}
                </span>
                <time className="font-mono text-xs text-ink-faint">{formatTime(s.start_seconds)}</time>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
