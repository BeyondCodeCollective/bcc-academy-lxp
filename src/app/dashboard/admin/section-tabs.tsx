import { SegmentedTabs } from "@/components/ui";

// One Manage item, several pages: each page keeps its own URL (so old links and
// bookmarks work) and renders this strip so the group reads as one place.

const ACCESS = [
  { id: "access", label: "Program access", href: "/dashboard/admin/access" },
  { id: "organizations", label: "Organizations", href: "/dashboard/admin/organizations" },
];

const INSIGHTS = [
  { id: "analytics", label: "Platform analytics", href: "/dashboard/admin/platform-analytics" },
  { id: "mvp", label: "MVP Dashboard", href: "/dashboard/admin/mvp" },
  { id: "health", label: "Platform health", href: "/dashboard/admin/health" },
];

const EVENTS = [
  { id: "events", label: "Events", href: "/dashboard/admin/events" },
  { id: "agreements", label: "Participation agreements", href: "/dashboard/admin/agreements" },
];

export const accessTabs = (active: "access" | "organizations") => (
  <SegmentedTabs tabs={ACCESS} active={active} ariaLabel="Program access and organizations" />
);
// Platform analytics and health are master only; MVP alone is not a choice.
export const insightsTabs = (active: "analytics" | "mvp" | "health", isMaster = true) =>
  isMaster ? <SegmentedTabs tabs={INSIGHTS} active={active} ariaLabel="Insights" /> : null;
export const eventsTabs = (active: "events" | "agreements") => (
  <SegmentedTabs tabs={EVENTS} active={active} ariaLabel="Events" />
);
