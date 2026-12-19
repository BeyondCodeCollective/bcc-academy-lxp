"use client";

import { Fragment, useState } from "react";
import { LIBRARY_TOPICS } from "@/lib/library/topics";

// Topic chips above the catalog grid. Filtering is in place (state, not navigation). The cards are
// rendered on the server and passed in, so this file holds no catalog data of its own.
export function TopicFilter({ items }: { items: { topic: string; node: React.ReactNode }[] }) {
  const [active, setActive] = useState<string>("All");
  const shown = active === "All" ? items : items.filter((i) => i.topic === active);
  const chip = (label: string) => {
    const on = active === label;
    return (
      <li key={label}>
        <button
          type="button"
          aria-pressed={on}
          onClick={() => setActive(label)}
          className={`min-h-11 border px-4 font-mono text-[0.8125rem] uppercase tracking-[0.1em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] ${
            on ? "border-ink bg-ink text-white" : "border-[var(--rule)] bg-white text-ink hover:border-ink"
          }`}
        >
          {label}
        </button>
      </li>
    );
  };
  return (
    <>
      <ul aria-label="Topics" className="mt-8 flex flex-wrap gap-2">
        {["All", ...LIBRARY_TOPICS.filter((t) => items.some((i) => i.topic === t))].map(chip)}
      </ul>
      <ul data-bcc-board data-library-board className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {shown.map((i, n) => (
          <Fragment key={n}>{i.node}</Fragment>
        ))}
      </ul>
    </>
  );
}
