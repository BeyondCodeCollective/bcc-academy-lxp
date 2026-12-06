import { hasCapability, canAccessAdminPanel, canManageStudents, canSwitchPrograms, canViewInsights } from "@/lib/roles";

export type ManageGroup = { label: string; items: { href: string; label: string }[] };

type Item = {
  href: string;
  label: string;
  /** Mirrors the gate on the page itself; a link a role cannot open is not shown. */
  allow: (a: Actor) => boolean;
  /** Show only when the CURRENT program context is one of these slugs. */
  programs?: string[];
};

type Actor = { role: string; isMaster: boolean };

const GROUPS: { label: string; items: Item[] }[] = [
  {
    label: "Content",
    items: [
      { href: "/dashboard/admin/programs", label: "Manage courses", allow: (a) => canManageStudents(a.role) },
      { href: "/dashboard/admin/announcements", label: "Announcements", allow: (a) => canAccessAdminPanel(a.role) },
      { href: "/dashboard/admin/landing", label: "Landing pages", allow: (a) => canManageStudents(a.role) },
      { href: "/dashboard/admin/media", label: "Photo library", allow: (a) => canSwitchPrograms(a.role) },
      { href: "/dashboard/admin/resources", label: "Resources", allow: (a) => canAccessAdminPanel(a.role) },
    ],
  },
  {
    label: "People",
    items: [
      { href: "/dashboard/admin/applications", label: "Applications", allow: (a) => canManageStudents(a.role) },
      { href: "/dashboard/admin/landing-signups", label: "Signups", allow: (a) => canManageStudents(a.role) },
      { href: "/dashboard/admin/events", label: "Events", allow: (a) => canManageStudents(a.role) },
      {
        href: "/dashboard/admin/locations",
        label: "Participant locations",
        allow: (a) => canViewInsights(a.role),
        programs: ["catalyst", "atg", "beyond-code-centers"],
      },
      { href: "/dashboard/admin/agreements", label: "Participation agreements", allow: (a) => hasCapability(a.role, "view_insights") },
      {
        href: "/dashboard/admin/instructor",
        label: "AI tutor handoffs",
        allow: (a) => a.isMaster || hasCapability(a.role, "facilitate_cohort"),
      },
      { href: "/dashboard/admin/access", label: "Program access", allow: (a) => a.isMaster },
    ],
  },
  {
    label: "Platform",
    items: [
      { href: "/dashboard/admin/features", label: "Settings", allow: (a) => canSwitchPrograms(a.role) },
      { href: "/dashboard/admin/organizations", label: "Organizations", allow: (a) => a.isMaster },
      { href: "/dashboard/admin/platform-analytics", label: "Platform analytics", allow: (a) => a.isMaster },
      { href: "/dashboard/admin/health", label: "Platform health", allow: (a) => a.isMaster },
    ],
  },
];

export function manageGroupsFor(actor: Actor, programSlug?: string): ManageGroup[] {
  return GROUPS.map((g) => ({
    label: g.label,
    items: g.items
      .filter((it) => it.allow(actor) && (!it.programs || (programSlug ? it.programs.includes(programSlug) : false)))
      .map(({ href, label }) => ({ href, label })),
  })).filter((g) => g.items.length > 0);
}
