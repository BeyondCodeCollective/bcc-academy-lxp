import { canManageStudents, canSwitchPrograms } from "@/lib/roles";

export type ManageGroup = { label: string; items: { href: string; label: string }[] };

type Item = {
  href: string | ((a: Actor) => string);
  label: string;
  /** Mirrors the gate on the page itself; a link a role cannot open is not shown. */
  allow: (a: Actor) => boolean;
};

type Actor = { role: string; isMaster: boolean };

const GROUPS: { label: string; items: Item[] }[] = [
  {
    label: "Content",
    items: [
      { href: "/dashboard/admin/programs/new", label: "Courses", allow: (a) => canManageStudents(a.role) },
      { href: "/dashboard/admin/landing", label: "Landing pages", allow: (a) => canManageStudents(a.role) },
      { href: "/dashboard/admin/media", label: "Photos", allow: (a) => canSwitchPrograms(a.role) },
    ],
  },
  {
    label: "People",
    items: [
      { href: "/dashboard/admin/applications", label: "Applications", allow: (a) => canManageStudents(a.role) },
      { href: "/dashboard/admin/landing-signups", label: "Signups", allow: (a) => canManageStudents(a.role) },
      { href: "/dashboard/admin/events", label: "Events", allow: (a) => canManageStudents(a.role) },
      { href: "/dashboard/admin/code-along-submissions", label: "Code Along submissions", allow: (a) => canManageStudents(a.role) },
    ],
  },
  {
    label: "Platform",
    items: [
      { href: "/dashboard/admin/access", label: "Program access and organizations", allow: (a) => a.isMaster },
      {
        href: (a) => (a.isMaster ? "/dashboard/admin/platform-analytics" : "/dashboard/admin/mvp"),
        label: "Insights",
        allow: (a) => a.isMaster || a.role === "super_admin",
      },
      { href: "/dashboard/admin/features", label: "Program features", allow: (a) => canSwitchPrograms(a.role) },
    ],
  },
];

export function manageGroupsFor(actor: Actor): ManageGroup[] {
  return GROUPS.map((g) => ({
    label: g.label,
    items: g.items
      .filter((it) => it.allow(actor))
      .map(({ href, label }) => ({ href: typeof href === "function" ? href(actor) : href, label })),
  })).filter((g) => g.items.length > 0);
}
