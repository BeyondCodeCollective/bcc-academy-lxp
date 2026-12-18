"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CaretDown } from "@phosphor-icons/react";

const LINK = "inline-flex min-h-11 items-center gap-2 px-2 font-mono text-sm hover:text-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]";

// Sits right under the part title: where you are, where you can go, and the whole episode list one
// tap away (an overlay, so opening it never shoves the video or the steps down). `children` is the
// server-rendered list, with the current episode marked and watched ones ticked. Remounted per
// episode (key) so the list is closed on arrival.
export function EpisodeBar({
  index,
  total,
  prevHref,
  nextHref,
  seriesHref,
  children,
}: {
  index: number;
  total: number;
  prevHref?: string;
  nextHref?: string;
  seriesHref: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <div ref={root} data-episode-bar className="relative mt-3 flex flex-wrap items-center justify-between gap-x-3 border-y border-[var(--rule)] py-0.5">
      <p className="font-mono text-sm font-semibold text-ink">Episode {index + 1} of {total}</p>
      <div className="flex flex-wrap items-center">
        {prevHref && (
          <Link href={prevHref} className={LINK}>
            <ArrowLeft size={16} weight="bold" aria-hidden="true" /> Previous
          </Link>
        )}
        {nextHref ? (
          <Link href={nextHref} className={LINK}>
            Next <ArrowRight size={16} weight="bold" aria-hidden="true" />
          </Link>
        ) : (
          <Link href={seriesHref} className={LINK}>
            Back to the series <ArrowRight size={16} weight="bold" aria-hidden="true" />
          </Link>
        )}
        <button type="button" aria-expanded={open} aria-controls="all-episodes" onClick={() => setOpen((o) => !o)} className={`${LINK} ml-1 border-l border-[var(--rule)] pl-3 font-semibold`}>
          All episodes
          <CaretDown size={14} weight="bold" aria-hidden="true" className={open ? "rotate-180" : ""} />
        </button>
      </div>
      <div id="all-episodes" hidden={!open} className="absolute inset-x-0 top-full z-30 max-h-[70svh] overflow-y-auto border border-ink bg-white p-3 lg:shadow-[6px_6px_0_rgba(0,0,0,0.9)] lg:left-auto lg:w-[420px]">
        {children}
      </div>
    </div>
  );
}
