"use client";

import type { ReactNode } from "react";
import { canViewInsights } from "@/lib/roles";
import { buttonClass } from "@/components/ui";
import { AnalyticsDashboard } from "./analytics-dashboard";
import type { EngagementAnalytics } from "./actions-analytics";
import { AdminTopTabs } from "./admin-top-tabs";
import { LocationsView } from "./locations/locations-view";
import type { LocationsData } from "@/lib/admin/locations-data";

type AnalyticsTabProps = {
  analyticsCourse: string | undefined;
  analyticsData: EngagementAnalytics | null;
  locationsData?: LocationsData | null;
  /** Server-rendered Overview strip; null for anyone but super-admins. */
  overviewPanel?: ReactNode;
  isManager: boolean;
  userRole: string;
  /** Rendered as a section of the stacked Analytics page: no switcher above it. */
  embedded?: boolean;
};

export function AnalyticsTab({
  analyticsCourse,
  analyticsData,
  locationsData = null,
  overviewPanel = null,
  isManager,
  userRole,
  embedded = false,
}: AnalyticsTabProps) {
  return (
    <div className="space-y-6">
      {!embedded && <AdminTopTabs current="analytics" sub="analytics" showInsights={canViewInsights(userRole)} showMvp={userRole === "super_admin"} isManager={isManager} />}
      {overviewPanel}
      {analyticsData ? (
        <AnalyticsDashboard data={analyticsData} course={analyticsCourse} />
      ) : (
        <p className="text-sm text-ink-faint">No analytics available for this program.</p>
      )}
      {locationsData && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-micro font-semibold uppercase tracking-[0.16em] text-ink-faint">
                Participant locations
              </h2>
              <p className="mt-1 text-sm text-ink-soft">
                Where hub participants live, from ZIP codes collected at signup and in surveys.
              </p>
            </div>
            <a href="/api/locations/csv" download className={buttonClass("secondary", "sm")}>
              Download CSV
            </a>
          </div>
          <LocationsView
            states={locationsData.states}
            totalParticipants={locationsData.totalParticipants}
            withZip={locationsData.withZip}
          />
        </section>
      )}
    </div>
  );
}
