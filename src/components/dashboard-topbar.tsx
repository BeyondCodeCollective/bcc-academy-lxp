"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ManageMenuProvider } from "@/app/dashboard/admin/manage-menu-context";
import { ManageMenu } from "@/app/dashboard/admin/manage-menu";
import type { ManageGroup } from "@/app/dashboard/admin/manage-menu-items";
import { UserMenu } from "@/components/user-menu";
import { CommandPalette, type SearchItem } from "@/components/command-palette";

type ProgramOption = { slug: string; name: string; domain: string; dnsReady?: boolean };

/**
 * Full-width top bar for the light learner shell (Meridian-style): program
 * breadcrumb on the left, a command-style search in the center, and account
 * controls on the right. A hairline gradient accent frames the top edge —
 * the shell's one signature flourish.
 */
export function DashboardTopBar({
  firstName,
  lastName,
  email,
  avatarUrl,
  canSwitch,
  programs,
  currentProgramSlug,
  searchItems = [],
  confined = false,
  hideSearch = false,
  tutorAvailable = false,
  workshopsAvailable = false,
  showAdminPanel = false,
  bcc,
}: {
  firstName: string;
  lastName: string;
  email: string | null;
  avatarUrl: string | null;
  canSwitch: boolean;
  programs: ProgramOption[];
  currentProgramSlug: string;
  searchItems?: SearchItem[];
  /** Pending registrant — hide program destinations from search. */
  confined?: boolean;
  /** Single-course event programs (e.g. BGC camps) — no search at all. */
  hideSearch?: boolean;
  /** Whether this program has the AI Tutor (Forte only today). */
  tutorAvailable?: boolean;
  /** Workshops are BGC-internal — hidden from search elsewhere. */
  workshopsAvailable?: boolean;
  /** Staff taking a course get the admin panel in the account menu. */
  showAdminPanel?: boolean;
  /** BCC hosts: render as the compact app header (logo, learner nav, account menu) on every viewport. */
  bcc?: {
    library: boolean;
    /** Set on admin pages: the header carries the admin navigation instead of the learner links. */
    admin?: { isManager: boolean; showInsights: boolean; showMvp: boolean; manage: ManageGroup[] };
  };
}) {
  const pathname = usePathname() ?? "";
  const tab = useSearchParams()?.get("tab") ?? "";
  // Breadcrumbs moved to a dedicated <Breadcrumbs> bar below the top bar (it
  // renders a full trail on all viewports). The top bar now just hosts search
  // and the account menu.
  if (bcc) {
    const admin = bcc.admin;
    const onAdmin = pathname.startsWith("/dashboard/admin");
    const adminLinks = admin
      ? [
          { label: "Admin", href: "/dashboard/admin", on: pathname === "/dashboard/admin" && (!tab || !["students", "student-work", "attendance", "insights", "analytics", "course-progress", "lunch-learn"].includes(tab)) },
          ...(admin.isManager
            ? [
                { label: "People", href: "/dashboard/admin?tab=students", on: pathname === "/dashboard/admin" && tab === "students" },
                {
                  label: admin.showInsights ? "Analytics" : "Attendance",
                  href: "/dashboard/admin?tab=attendance",
                  on: pathname === "/dashboard/admin" && ["attendance", "insights", "analytics", "course-progress"].includes(tab),
                },
              ]
            : []),
          ...(admin.isManager && admin.showMvp
            ? [{ label: "MVP Dashboard", href: "/dashboard/admin/mvp", on: pathname.startsWith("/dashboard/admin/mvp") }]
            : []),
        ]
      : null;
    // One header for everyone signed in. Admin is a mode entered from the account menu, so the
    // learner links never change under the user.
    const links = [
      { label: "My courses", href: "/dashboard", on: pathname.startsWith("/dashboard") && !onAdmin },
      ...(bcc.library ? [{ label: "Library", href: "/library", on: pathname.startsWith("/library") }] : []),
      { label: "Events", href: "/events", on: pathname.startsWith("/events") },
    ];
    return (
      <header className="bcc-app-hdr sticky top-0 z-30">
        <div className="bcc-app-hdr-bar">
          <Link href="/dashboard" aria-label="Beyond Code Collective, my courses" className="bcc-app-hdr-logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/bcc-logo-horizontal.svg" alt="" width={1047} height={84} />
          </Link>
          <nav aria-label="Learner" className="bcc-app-hdr-nav font-mono">
            {links.map((l) => (
              <Link key={l.href} href={l.href} aria-current={l.on ? "page" : undefined}>
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="bcc-app-hdr-tools">
            {!hideSearch && (
              <CommandPalette items={searchItems} confined={confined} tutorAvailable={tutorAvailable} workshopsAvailable={workshopsAvailable} iconTrigger />
            )}
            <UserMenu
              variant="topbar"
              firstName={firstName}
              lastName={lastName}
              email={email}
              avatarUrl={avatarUrl}
              canSwitch={canSwitch}
              programs={programs}
              currentProgramSlug={currentProgramSlug}
              showAdminPanel={showAdminPanel}
              siteLink
            />
          </div>
        </div>
        {admin && adminLinks && (
          <div className="bcc-admin-bar" data-bcc-admin-bar>
            <span className="bcc-admin-bar-label font-mono">Admin mode</span>
            <nav aria-label="Admin" className="bcc-admin-bar-nav font-mono">
              {adminLinks.map((l) => (
                <Link key={l.href} href={l.href} aria-current={l.on ? "page" : undefined}>
                  {l.label}
                </Link>
              ))}
            </nav>
            <div className="bcc-admin-bar-tools">
              {admin && admin.isManager && admin.manage.length > 0 && (
              <ManageMenuProvider groups={admin.manage}>
                <ManageMenu />
              </ManageMenuProvider>
            )}
              <Link href="/dashboard" className="bcc-admin-bar-back font-mono">
                Back to learning
              </Link>
            </div>
          </div>
        )}
      </header>
    );
  }
  return (
    <div className="sticky top-0 z-20 hidden md:block">
      <div className="shell-topbar flex h-14 items-center gap-3 px-4 sm:px-6">
        {/* Working ⌘K command palette. Camp programs drop it entirely — the
            spacer keeps the bell/account menu pinned right. */}
        {hideSearch ? (
          <div className="flex-1" aria-hidden />
        ) : (
          <CommandPalette items={searchItems} confined={confined} tutorAvailable={tutorAvailable} workshopsAvailable={workshopsAvailable} />
        )}

        <div className="flex shrink-0 items-center gap-1">
          {/* No bell: it was a handler-less placeholder. A notifications
             dropdown (announcements + feedback, the data already exists)
             can bring it back WITH behavior. */}
          <UserMenu
            variant="topbar"
            firstName={firstName}
            lastName={lastName}
            email={email}
            avatarUrl={avatarUrl}
            canSwitch={canSwitch}
            programs={programs}
            currentProgramSlug={currentProgramSlug}
            showAdminPanel={showAdminPanel}
          />
        </div>
      </div>
    </div>
  );
}
