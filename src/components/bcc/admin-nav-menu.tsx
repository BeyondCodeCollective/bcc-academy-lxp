"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { CaretDown } from "@phosphor-icons/react";
import type { ManageGroup } from "@/app/dashboard/admin/manage-menu-items";

type AdminNav = { isManager: boolean; showInsights: boolean; showMvp: boolean; manage: ManageGroup[] };

// The same word never shows twice on one screen, so the menu items that echo a header link get their own names.
const RENAME: Record<string, string> = { Events: "Event manager", Courses: "Course builder" };

const ANALYTICS_TABS = ["attendance", "insights", "analytics", "course-progress"];
const HOME_TABS_OFF = ["students", "student-work", "lunch-learn", ...ANALYTICS_TABS];

/**
 * The header's Admin item: one dropdown holding the admin sections and the old Manage list.
 * Same look as the other header links; active on any /dashboard/admin page.
 */
export function AdminNavMenu({ admin }: { admin: AdminNav }) {
  const pathname = usePathname() ?? "";
  const tab = useSearchParams()?.get("tab") ?? "";
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const onAdmin = pathname.startsWith("/dashboard/admin");
  const home = pathname === "/dashboard/admin";

  const sections = [
    { label: "Overview", href: "/dashboard/admin", on: home && !HOME_TABS_OFF.includes(tab) },
    ...(admin.isManager
      ? [
          { label: "People", href: "/dashboard/admin?tab=students", on: home && tab === "students" },
          {
            label: admin.showInsights ? "Analytics" : "Attendance",
            href: "/dashboard/admin?tab=attendance",
            on: home && ANALYTICS_TABS.includes(tab),
          },
        ]
      : []),
    ...(admin.isManager && admin.showMvp
      ? [{ label: "MVP Dashboard", href: "/dashboard/admin/mvp", on: pathname.startsWith("/dashboard/admin/mvp") }]
      : []),
  ];
  const manage = admin.isManager ? admin.manage : [];
  const groups = [
    sections,
    ...manage.map((g) => g.items.map((it) => ({ label: RENAME[it.label] ?? it.label, href: it.href, on: pathname.startsWith(it.href) }))),
  ];

  const close = (focus = false) => {
    setOpen(false);
    if (focus) btn.current?.focus();
  };

  // Fixed positioning so the nav's horizontal scroll on phones never clips the panel.
  useEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const w = panel.current?.offsetWidth ?? 240;
    setPos({ top: r.bottom, left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>("a")?.focus();
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = Array.from(panel.current?.querySelectorAll<HTMLElement>("a") ?? []);
        const i = items.indexOf(document.activeElement as HTMLElement);
        const next = e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
        items[next]?.focus();
      } else if (e.key === "Tab") {
        setOpen(false);
      }
    };
    const onScroll = () => setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  return (
    <div ref={wrap} className="bcc-admin-menu" data-admin-menu>
      <button
        ref={btn}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-current={onAdmin ? "page" : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        Admin
        <CaretDown size={11} weight="bold" aria-hidden className={open ? "rotate-180" : ""} />
      </button>
      {open && (
        <div ref={panel} id={id} role="menu" aria-label="Admin sections" className="bcc-admin-menu-panel font-mono" style={{ top: pos.top, left: pos.left }}>
          {groups.map((items, gi) => (
            <div key={gi} role="group" className="bcc-admin-menu-group">
              {items.map((it) => (
                <Link key={it.href} href={it.href} role="menuitem" aria-current={it.on ? "page" : undefined} onClick={() => setOpen(false)}>
                  {it.label}
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
