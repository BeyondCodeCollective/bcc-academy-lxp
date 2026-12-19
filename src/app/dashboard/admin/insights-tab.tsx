"use client";

import { canViewInsights } from "@/lib/roles";
import { InsightsDashboard } from "./insights/insights-dashboard";
import type { InsightsData } from "./page";
import { AdminTopTabs } from "./admin-top-tabs";
import { CourseSurveyLinks, type CourseSurveyRow } from "./course-survey-links";

type InsightsTabProps = {
  insightsData: InsightsData | null;
  isManager: boolean;
  userRole: string;
  courseSurveySummary: CourseSurveyRow[];
  /** Rendered as a section of the stacked Analytics page: no switcher above it. */
  embedded?: boolean;
};

export function InsightsTab({
  insightsData,
  isManager,
  userRole,
  courseSurveySummary,
  embedded = false,
}: InsightsTabProps) {
  return (
    <div className="space-y-6">
      {!embedded && <AdminTopTabs current="analytics" sub="insights" showInsights={canViewInsights(userRole)} showMvp={userRole === "super_admin"} isManager={isManager} />}


      {insightsData ? (
        <InsightsDashboard
          sections={insightsData.sections}
          programs={insightsData.programs}
          totalResponses={insightsData.totalResponses}
          pulseCourses={insightsData.pulseCourses}
        />
      ) : canViewInsights(userRole) ? (
        <div className="panel p-8 text-center space-y-2">
          <p className="text-sm font-medium text-ink">
            Analytics didn&apos;t load
          </p>
          <p className="text-sm text-ink-soft">
            Refresh the page. If it still doesn&apos;t load, the survey
            query may have failed — check the Vercel runtime logs for this
            request.
          </p>
        </div>
      ) : (
        <div className="panel p-8 text-center">
          <p className="text-sm text-ink-soft">
            Analytics are only available to admins.
          </p>
        </div>
      )}

      {canViewInsights(userRole) && (
        <section className="space-y-3">
          <h2 className="text-micro font-semibold uppercase tracking-[0.16em] text-ink-faint">
            Results by course
          </h2>
          <CourseSurveyLinks rows={courseSurveySummary} />
        </section>
      )}
    </div>
  );
}
