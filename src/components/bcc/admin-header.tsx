"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { List, X } from "@phosphor-icons/react";
import { UserMenu } from "@/components/user-menu";
import { AskLxp } from "@/app/dashboard/admin/ask-lxp";
import { ManageMenu } from "@/app/dashboard/admin/manage-menu";
import { ManageMenuProvider, useManageGroups } from "@/app/dashboard/admin/manage-menu-context";
import type { ManageGroup } from "@/app/dashboard/admin/manage-menu-items";

export type BccAdminNav = { isManager: boolean; showInsights: boolean; showMvp: boolean; askLxp?: boolean; groups: ManageGroup[] };

type ProgramOption = { slug: string; name: string; domain: string; dnsReady?: boolean };

const ANALYTICS_TABS = ["attendance", "insights", "analytics", "course-progress"];
const OTHER_HOME_TABS = ["students", "student-work", "lunch-learn", ...ANALYTICS_TABS];
const BAR_NAMES: Record<string, string> = { Courses: "Course builder", Events: "Event manager" };

/**
 * The admin mode header: the one navigation row on every admin page. Logo, an ADMIN tag, the section
 * tabs where learner links normally sit, then Manage and the account menu. No search, no learner links.
 * On phones the tabs and Manage fold into one menu button.
 */
export function BccAdminHeader({
  nav,
  firstName,
  lastName,
  email,
  avatarUrl,
  canSwitch,
  programs,
  currentProgramSlug,
}: {
  nav: BccAdminNav;
  firstName: string;
  lastName: string;
  email: string | null;
  avatarUrl: string | null;
  canSwitch: boolean;
  programs: ProgramOption[];
  currentProgramSlug: string;
}) {
  const pathname = usePathname() ?? "";
  const tab = useSearchParams()?.get("tab") ?? "";
  const home = pathname === "/dashboard/admin";

  const tabs = [
    { label: "Today", href: "/dashboard/admin", on: home && !OTHER_HOME_TABS.includes(tab) },
    ...(nav.isManager
      ? [
          { label: "People", href: "/dashboard/admin?tab=students", on: home && (tab === "students" || tab === "student-work") },
          { label: nav.showInsights ? "Analytics" : "Attendance", href: "/dashboard/admin?tab=attendance", on: home && ANALYTICS_TABS.includes(tab) },
        ]
      : []),
    ...(nav.isManager && nav.showMvp ? [{ label: "MVP dashboard", href: "/dashboard/admin/mvp", on: pathname.startsWith("/dashboard/admin/mvp") }] : []),
  ];
  const showTabs = tabs.length > 1;

  return (
    <ManageMenuProvider groups={nav.groups}>
      <header className="bcc-app-hdr bcc-admin-hdr sticky top-0 z-30">
        <div className="bcc-app-hdr-bar">
          <Link href="/dashboard/admin" aria-label="Beyond Code Collective, admin home" className="bcc-app-hdr-logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/bcc-logo-horizontal.svg" alt="" width={1047} height={84} />
          </Link>
          <span className="bcc-admin-tag font-mono">Admin</span>
          {showTabs && (
            <nav aria-label="Admin" className="bcc-app-hdr-nav bcc-admin-nav font-mono">
              {tabs.map((t) => (
                <Link key={t.href} href={t.href} aria-current={t.on ? "page" : undefined}>
                  {t.label}
                </Link>
              ))}
            </nav>
          )}
          <div className="bcc-app-hdr-tools">
            {nav.askLxp && <AskLxp />}
            {nav.isManager && (
              <div className="bcc-admin-manage-desktop">
                <ManageMenu compact />
              </div>
            )}
            {(showTabs || nav.isManager) && <AdminPhoneMenu tabs={tabs} />}
            <UserMenu
              variant="topbar"
              firstName={firstName}
              lastName={lastName}
              email={email}
              avatarUrl={avatarUrl}
              canSwitch={canSwitch}
              programs={programs}
              currentProgramSlug={currentProgramSlug}
              showAdminPanel={false}
              siteLink
              modeLink={{ label: "Learner view", href: "/dashboard?view=learner" }}
            />
          </div>
        </div>
      </header>
    </ManageMenuProvider>
  );
}

/** Phones only: one button that holds the section tabs and the Manage items. */
function AdminPhoneMenu({ tabs }: { tabs: { label: string; href: string; on: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const groups = useManageGroups();
  const pathname = usePathname() ?? "";
  return (
    <div className="bcc-admin-phone-menu relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Admin menu"
        onClick={() => setOpen((v) => !v)}
        className="grid h-11 w-11 place-items-center border border-black bg-transparent"
      >
        {open ? <X size={18} weight="bold" aria-hidden /> : <List size={18} weight="bold" aria-hidden />}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-1.5 max-h-[75vh] w-64 overflow-y-auto border border-black bg-white shadow-lg">
          <div className="font-mono py-1.5 text-sm uppercase">
            {tabs.map((t) => (
              <Link
                key={t.href}
                href={t.href}
                role="menuitem"
                aria-current={t.on ? "page" : undefined}
                onClick={() => setOpen(false)}
                className={`block px-3.5 py-3 ${t.on ? "bg-paper-tint font-semibold" : ""}`}
              >
                {t.label}
              </Link>
            ))}
          </div>
          {groups.map((g, gi) => (
            <div key={g.label} className="border-t border-rule py-1.5">
              {gi === 0 && <p className="font-mono px-3.5 pb-1 pt-1.5 text-micro uppercase tracking-[0.12em] text-ink-faint">Manage</p>}
              {g.items.map((it) => (
                <Link
                  key={it.href}
                  href={it.href}
                  role="menuitem"
                  aria-current={pathname.startsWith(it.href) ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className={`block px-3.5 py-2.5 text-sm ${pathname.startsWith(it.href) ? "bg-paper-tint font-semibold" : ""}`}
                >
                  {BAR_NAMES[it.label] ?? it.label}
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
