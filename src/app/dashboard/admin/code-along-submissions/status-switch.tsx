"use client";

import { useState, useTransition } from "react";
import { setSubmissionStatusAction } from "./actions";

const OPTIONS = ["new", "reviewed", "featured"] as const;

export function StatusSwitch({ id, status }: { id: string; status: string }) {
  const [current, setCurrent] = useState(status);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <div>
      <div role="group" aria-label="Status" className="inline-flex overflow-hidden rounded-lg border border-rule">
        {OPTIONS.map((o) => (
          <button
            key={o}
            type="button"
            disabled={pending}
            aria-pressed={current === o}
            onClick={() => start(async () => {
              const r = await setSubmissionStatusAction(id, o);
              if (r.success) { setCurrent(o); setError(""); } else setError(r.error ?? "Could not update.");
            })}
            className={`px-4 py-2 text-sm capitalize focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--primary)] ${current === o ? "bg-ink text-white" : "bg-white text-ink hover:bg-paper-tint-soft"}`}
          >
            {o}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-ink-faint">Moving up to reviewed or featured emails the learner.</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}
