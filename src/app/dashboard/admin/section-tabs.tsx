import Link from "next/link";

// One Manage item, several pages: each page keeps its own URL (so old links and bookmarks work).
// There is no switcher between them. A page links to its sibling from one quiet line, named
// after the sibling's own page title so no word repeats on screen.

function SiblingLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="text-sm font-medium text-ink underline underline-offset-4 hover:text-primary">
      {label}
    </Link>
  );
}

export const accessTabs = (active: "access" | "organizations") =>
  active === "access" ? (
    <SiblingLink href="/dashboard/admin/organizations" label="Separate workspaces" />
  ) : (
    <SiblingLink href="/dashboard/admin/access" label="Who can see a second program" />
  );

// Platform analytics and health are master only. The MVP dashboard has its own header tab.
export const insightsTabs = (active: "analytics" | "mvp" | "health", isMaster = true) => {
  if (!isMaster) return null;
  return active === "health" ? (
    <SiblingLink href="/dashboard/admin/platform-analytics" label="Whole-platform numbers" />
  ) : (
    <SiblingLink href="/dashboard/admin/health" label="Sentinel checks" />
  );
};

export const eventsTabs = (active: "events" | "agreements") =>
  active === "events" ? (
    <SiblingLink href="/dashboard/admin/agreements" label="Who has signed" />
  ) : (
    <SiblingLink href="/dashboard/admin/events" label="Registrations and attendees" />
  );
