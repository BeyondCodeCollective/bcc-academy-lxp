"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ManageMenu } from "@/app/dashboard/admin/manage-menu";

export type AdminBarProps = { isManager: boolean; showInsights: boolean; showMvp: boolean };

const ANALYTICS_TABS = ["attendance", "insights", "analytics", "course-progress"];
const OTHER_HOME_TABS = ["students", "student-work", "lunch-learn", ...ANALYTICS_TABS];

/**
 * The one admin row, at the top of every /dashboard/admin page on BCC: section tabs, then Manage at the right end.
 * Pages choose their own column width, so the row measures the page body right after it and lines up with that.
 */
export function AdminBar({ isManager, showInsights, showMvp }: AdminBarProps) {
  const pathname = usePathname() ?? "";
  const tab = useSearchParams()?.get("tab") ?? "";
  const home = pathname === "/dashboard/admin";
  const root = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<{ marginLeft: number; width: number } | null>(null);

  const tabs = [
    { label: "Today", href: "/dashboard/admin", on: home && !OTHER_HOME_TABS.includes(tab) },
    ...(isManager
      ? [
          { label: "People", href: "/dashboard/admin?tab=students", on: home && (tab === "students" || tab === "student-work") },
          { label: showInsights ? "Analytics" : "Attendance", href: "/dashboard/admin?tab=attendance", on: home && ANALYTICS_TABS.includes(tab) },
        ]
      : []),
    ...(isManager && showMvp ? [{ label: "MVP dashboard", href: "/dashboard/admin/mvp", on: pathname.startsWith("/dashboard/admin/mvp") }] : []),
  ];

  useLayoutEffect(() => {
    const el = root.current;
    if (!el?.parentElement) return;
    const ro = new ResizeObserver(() => measure());
    let watched: Element | null = null;
    function measure() {
      const page = el!.nextElementSibling as HTMLElement | null;
      if (!page) return;
      if (page !== watched) {
        if (watched) ro.unobserve(watched);
        ro.observe(page);
        watched = page;
      }
      const r = page.getBoundingClientRect();
      const cs = getComputedStyle(page);
      const pl = parseFloat(cs.paddingLeft) || 0;
      const pr = parseFloat(cs.paddingRight) || 0;
      const next = { marginLeft: r.left + pl - el!.getBoundingClientRect().left, width: r.width - pl - pr };
      setFrame((prev) =>
        prev && Math.abs(prev.marginLeft - next.marginLeft) < 0.5 && Math.abs(prev.width - next.width) < 0.5 ? prev : next,
      );
    }
    measure();
    const mo = new MutationObserver(measure);
    mo.observe(el.parentElement, { childList: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [pathname]);

  if (tabs.length < 2 && !isManager) return null;

  return (
    <div ref={root} className="bcc-admin-bar">
      <div
        className="bcc-admin-bar-row"
        style={frame ? { marginLeft: frame.marginLeft, width: frame.width } : undefined}
      >
        <nav aria-label="Admin" className="bcc-admin-bar-tabs font-mono">
          {tabs.map((t) => (
            <Link key={t.href} href={t.href} aria-current={t.on ? "page" : undefined}>
              {t.label}
            </Link>
          ))}
        </nav>
        {isManager && <ManageMenu compact />}
      </div>
    </div>
  );
}
