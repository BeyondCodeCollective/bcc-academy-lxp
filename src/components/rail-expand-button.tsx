"use client";

import { CaretLeft, CaretRight } from "@phosphor-icons/react";

/**
 * Switches an icon-rail sidebar to the full sidebar and back by flipping
 * data-nav-rail-open on <html> (CSS does the rest). Stateless on purpose: the
 * rail and the full sidebar each render one, so neither owns the state.
 */
export function RailExpandButton({ mode }: { mode: "expand" | "collapse" }) {
  const expand = mode === "expand";
  return (
    <button
      type="button"
      onClick={() => {
        document.documentElement.dataset.navRailOpen = String(expand);
      }}
      aria-label={expand ? "Expand sidebar" : "Collapse sidebar"}
      className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-paper-tint hover:text-ink md:flex ${
        expand ? "rail-tip-host" : ""
      }`}
    >
      {expand ? (
        <CaretRight size={16} weight="bold" aria-hidden />
      ) : (
        <CaretLeft size={16} weight="bold" aria-hidden />
      )}
      {expand && (
        <span className="rail-tip" aria-hidden>
          Expand sidebar
        </span>
      )}
    </button>
  );
}
