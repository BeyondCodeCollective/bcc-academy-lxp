"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Gear, CaretDown } from "@phosphor-icons/react";
import { buttonClass } from "@/components/ui";

import { useManageGroups } from "./manage-menu-context";
import { pickManageAlign } from "./manage-menu-align";

// One menu for every admin page. The items are filtered once on the server by
// the same capability checks the pages use (see manage-menu-items.ts) and handed
// down through context from admin/layout.tsx, so the menu cannot differ by page.
// The Course builder and Event manager names keep the menu from repeating the header's Courses and Events.
const BAR_NAMES: Record<string, string> = { Courses: "Course builder", Events: "Event manager" };

export function ManageMenu({ compact = false }: { compact?: boolean } = {}) {
  const groups = useManageGroups();
  const [open, setOpen] = useState(false);
  const [align, setAlign] = useState<"left" | "right">("left");
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  // The button sits at the left of the content on some pages and the right on
  // others, so measure on open and hang the panel from whichever edge has room.
  useLayoutEffect(() => {
    if (!open || !ref.current || !panelRef.current) return;
    setAlign(
      pickManageAlign(
        ref.current.getBoundingClientRect().left,
        panelRef.current.offsetWidth,
        document.documentElement.clientWidth,
      ),
    );
  }, [open]);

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

  return (
    <div ref={ref} {...(compact ? { "data-admin-manage": "" } : { "data-manage-menu": "" })} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Manage"
        className={buttonClass("secondary", "sm")}
      >
        <Gear size={13} weight="bold" aria-hidden />
        <span className="bcc-manage-label">Manage</span>
        <CaretDown
          size={11}
          weight="bold"
          aria-hidden
          className={`bcc-manage-label transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        // One column per visible group, side by side, so thirteen items read
        // as three short lists instead of one viewport-height tower. On phones
        // the columns stack back up and the panel scrolls within 70vh.
        <div
          ref={panelRef}
          role="menu"
          className={`absolute ${compact || align !== "left" ? "right-0" : "left-0"} z-30 mt-1.5 max-h-[70vh] w-56 overflow-y-auto rounded-lg border border-rule bg-surface-elevated shadow-lg motion-safe:animate-[fadeIn_150ms_ease-out] sm:max-h-none sm:w-max sm:max-w-[calc(100vw-2rem)] sm:overflow-hidden`}
        >
          <div className={`flex flex-col ${compact ? "" : "sm:flex-row"}`}>
            {groups.map((g, gi) => (
              <div
                key={g.label}
                className={`py-1.5 ${compact ? "" : "sm:w-48"} ${
                  gi > 0 ? (compact ? "border-t border-rule" : "border-t border-rule sm:border-t-0 sm:border-l") : ""
                }`}
              >
                {!compact && <p className="px-3.5 pb-1 pt-1.5 text-micro font-semibold uppercase tracking-[0.12em] text-ink-faint">
                  {g.label}
                </p>}
                {g.items.map((it) => {
                  const active = pathname.startsWith(it.href);
                  return (
                    <Link
                      key={it.href}
                      href={it.href}
                      role="menuitem"
                      aria-current={active ? "page" : undefined}
                      onClick={() => setOpen(false)}
                      className={`block px-3.5 py-2 text-sm transition-colors hover:bg-paper-tint ${
                        active ? "bg-paper-tint font-semibold text-ink" : "text-ink"
                      }`}
                    >
                      {compact ? (BAR_NAMES[it.label] ?? it.label) : it.label}
                    </Link>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
