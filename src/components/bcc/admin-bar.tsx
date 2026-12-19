"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ManageMenu } from "@/app/dashboard/admin/manage-menu";

export type AdminBarProps = { isManager: boolean; showInsights: boolean; showMvp: boolean };

const ANALYTICS_TABS = ["attendance", "insights", "analytics", "course-progress"];
const OTHER_HOME_TABS = ["students", "student-work", "lunch-learn", ...ANALYTICS_TABS];

/**
 * The one admin row, at the top of every /dashboard/admin page on BCC: section tabs, then Manage at the right end.
 * It sits inside the admin layout frame, so it shares one width and left edge with every page body.
 */
export function AdminBar({ isManager, showInsights, showMvp }: AdminBarProps) {
  const pathname = usePathname() ?? "";
  const tab = useSearchParams()?.get("tab") ?? "";
  const home = pathname === "/dashboard/admin";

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

  if (tabs.length < 2 && !isManager) return null;

  return (
    <div className="bcc-admin-bar">
      <div className="bcc-admin-bar-row">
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
