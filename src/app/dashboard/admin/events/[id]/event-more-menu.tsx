"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { DotsThree } from "@phosphor-icons/react";
import { buttonClass } from "@/components/ui";

type Item = { label: string; href: string; download?: boolean };

/** Rarer per-event actions, tucked behind one button so the toolbar stays one tidy row. */
export function EventMoreMenu({ items }: { items: Item[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const itemClass = "block px-3.5 py-2 text-sm text-ink transition-colors hover:bg-paper-tint";

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={buttonClass("secondary", "sm")}
      >
        <DotsThree size={16} weight="bold" aria-hidden />
        More
      </button>
      {open && (
        <div
          role="menu"
          className="absolute left-0 z-30 mt-1.5 w-48 overflow-hidden rounded-lg border border-rule bg-surface-elevated py-1.5 shadow-lg motion-safe:animate-[fadeIn_150ms_ease-out]"
        >
          {items.map((it) =>
            it.download ? (
              <a key={it.href} href={it.href} role="menuitem" onClick={() => setOpen(false)} className={itemClass}>
                {it.label}
              </a>
            ) : (
              <Link key={it.href} href={it.href} role="menuitem" onClick={() => setOpen(false)} className={itemClass}>
                {it.label}
              </Link>
            ),
          )}
        </div>
      )}
    </div>
  );
}
