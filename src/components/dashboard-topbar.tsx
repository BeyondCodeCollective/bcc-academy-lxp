"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AskLxp } from "@/app/dashboard/admin/ask-lxp";
import { LEARN_LIVE, LEARN_ON_DEMAND } from "@/lib/bcc-site-nav";
import { UserMenu } from "@/components/user-menu";
import { CommandPalette, type SearchItem } from "@/components/command-palette";
import { BccAdminHeader, type BccAdminNav } from "@/components/bcc/admin-header";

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
  askLxp = false,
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
  /** Admins on admin pages get the Ask LXP assistant button. */
  askLxp?: boolean;
  /** BCC hosts: render as the compact app header (logo, learner nav, account menu) on every viewport. */
  bcc?: {
    library: boolean;
    /** Set for admins: on admin pages the whole header becomes the admin header. */
    admin?: BccAdminNav;
  };
}) {
  const pathname = usePathname() ?? "";
  // Breadcrumbs moved to a dedicated <Breadcrumbs> bar below the top bar (it
  // renders a full trail on all viewports). The top bar now just hosts search
  // and the account menu.
  if (bcc) {
    const onAdmin = pathname.startsWith("/dashboard/admin");
    // Two modes, one nav row each. Admin pages swap the whole header; learner pages never show admin links.
    if (onAdmin && bcc.admin) {
      return (
        <BccAdminHeader
          nav={bcc.admin}
          firstName={firstName}
          lastName={lastName}
          email={email}
          avatarUrl={avatarUrl}
          canSwitch={canSwitch}
          programs={programs}
          currentProgramSlug={currentProgramSlug}
        />
      );
    }
    const links = [
      ...(bcc.library ? [{ label: "Library", href: LEARN_ON_DEMAND, on: false }] : []),
      { label: "Events", href: LEARN_LIVE, on: false },
    ];
    return (
      <header className="bcc-app-hdr sticky top-0 z-30">
        <div className="bcc-app-hdr-bar">
          <Link href="/dashboard" aria-label="Beyond Code Collective, home" aria-current={pathname === "/dashboard" ? "page" : undefined} className="bcc-app-hdr-logo">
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
              showAdminPanel={false}
              siteLink
              modeLink={bcc.admin ? { label: "Run the academy", href: "/dashboard/admin" } : undefined}
            />
          </div>
        </div>
      </header>
    );
  }
  return (
    <div className="sticky top-0 z-20 hidden md:block">
      <div className="shell-topbar flex h-14 items-center gap-3 px-4 sm:px-6">
        {/* Working ⌘K command palette. Camp programs and admin pages drop it
            (Ask LXP owns ⌘K on admin); the spacer keeps the account menu
            pinned right. */}
        {hideSearch || pathname.startsWith("/dashboard/admin") ? (
          <div className="flex-1" aria-hidden />
        ) : (
          <CommandPalette items={searchItems} confined={confined} tutorAvailable={tutorAvailable} workshopsAvailable={workshopsAvailable} />
        )}

        <div className="flex shrink-0 items-center gap-2">
          {askLxp && pathname.startsWith("/dashboard/admin") && <AskLxp />}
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
            modeLink={pathname.startsWith("/dashboard/admin") ? { label: "Learner view", href: "/dashboard" } : undefined}
          />
        </div>
      </div>
    </div>
  );
}
