"use client";

import { useEffect, useRef, useState } from "react";
import { SlidersHorizontal } from "@phosphor-icons/react";

/**
 * Icon-rail home for the controls the full sidebar shows inline (text size,
 * read aloud, notifications). One button opens a small popover beside the rail.
 */
export function NavRailSettings({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="Display and accessibility"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="rail-tip-host flex h-10 w-10 items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-paper-tint hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <SlidersHorizontal size={20} weight="bold" aria-hidden />
        {!open && <span className="rail-tip" aria-hidden>Display and accessibility</span>}
      </button>
      {open && (
        <div
          role="group"
          aria-label="Display and accessibility"
          className="absolute bottom-0 left-full z-50 ml-2 flex w-64 flex-col gap-1 rounded-xl border border-rule bg-paper p-2 shadow-lg"
        >
          {children}
        </div>
      )}
    </div>
  );
}
