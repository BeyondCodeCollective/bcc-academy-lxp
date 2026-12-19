import { redirect } from "next/navigation";
import { MVP_SUPPRESSION_REASON } from "@/lib/mvp/privacy";
import Link from "next/link";
import { LinkPending } from "@/components/link-pending";
import { getSessionContext } from "@/lib/auth/session";
import { canViewMvp } from "@/lib/roles";
import { AdminTopTabs } from "../admin-top-tabs";
import { getMvpDashboardData } from "@/lib/mvp/queries";
import { MvpOverview } from "./mvp-components/mvp-overview";
import { refreshMvpOverview } from "./overview-actions";
import { buildMvpOverviewSnapshot } from "@/lib/mvp/overview-snapshot";
import { WorkspaceLayout } from "./mvp-components/workspace-layout";
import { LearnerFilterBar } from "./mvp-components/learner-filters";
import { getMvpLearnerFilterOptions } from "@/lib/mvp/learner-queries";
import { searchMvpLearners } from "./learner-actions";

const FILTER_KEYS = ["programId", "courseSlug", "city", "startDate", "endDate", "learnerStatus"] as const;

// No switcher: each MVP page links to the other from one quiet line.
function WorkspaceLink({ active }: { active: "impact" | "learners" }) {
  return (
    <Link
      href={active === "impact" ? "/dashboard/admin/mvp?view=learners" : "/dashboard/admin/mvp"}
      className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink underline underline-offset-4 hover:text-primary"
    >
      {active === "impact" ? "Find a learner" : "Program results"}
      <LinkPending />
    </Link>
  );
}

export default async function MvpDashboardPage({ searchParams }: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const context = await getSessionContext();

    // if user isn't signed in, redirect to login page
    if (!context) {
        redirect("/login");
    }

    const role = context?.student?.role ?? "student";
    if (!canViewMvp(role) || role !== "super_admin") {
        redirect("/dashboard");
    }

    const params = await searchParams;
    // The Programs tab folded into Impact and Commitments was removed. Old links
    // keep their filters and land on the single Impact page.
    if (params.view === "programs" || params.view === "commitments") {
        const legacy = new URLSearchParams();
        if (params.view === "programs") for (const key of FILTER_KEYS) {
            const value = params[key];
            if (typeof value === "string" && value) legacy.set(key, value);
        }
        redirect(`/dashboard/admin/mvp${legacy.size ? `?${legacy}` : ""}`);
    }

    // Options are authorized independently; other pages' URL filters are not
    // inherited. Learners owns its local search/filter state and server requests.
    if (params.view === "learners") {
        let options: Awaited<ReturnType<typeof getMvpLearnerFilterOptions>> | undefined;
        try {
            options = await getMvpLearnerFilterOptions();
        } catch {
            // Do not serialize database errors or inaccessible option details.
            options = undefined;
        }
        return <main className="mx-auto w-full max-w-7xl px-6 py-6">
            <AdminTopTabs current="mvp" showInsights isManager showMvp />
            <WorkspaceLayout>
                <header className="mb-6">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                        <h1 className="text-2xl font-semibold text-ink">Learner search</h1>
                        <WorkspaceLink active="learners" />
                    </div>
                    <p className="mt-2 text-sm text-ink-soft">Find learners and explore recorded course activity across your accessible programs.</p>
                </header>
                {!options && <p role="alert" className="mb-4 text-sm text-ink">Unable to load authorized learner filters. Check your access and <Link href="/dashboard/admin/mvp?view=learners" className="underline">reload Learners</Link>.</p>}
                <LearnerFilterBar options={options} searchAction={options ? searchMvpLearners : undefined} />
            </WorkspaceLayout>
        </main>;
    }
    // The unfiltered overview snapshot does not depend on the filtered load, so
    // start it now instead of after. A failure still surfaces where it is awaited.
    const hasOverviewFilters = ["programId", "courseSlug", "city", "startDate", "endDate"].some(key => Boolean(params[key]))
        || Boolean(params.learnerStatus && params.learnerStatus !== "all");
    const overviewPromise = !hasOverviewFilters ? Promise.resolve(null) : refreshMvpOverview();
    overviewPromise.catch(() => {});
    let loaded: Awaited<ReturnType<typeof getMvpDashboardData>>;
    try {
        loaded = await getMvpDashboardData(params, { includeDemographics: true, includeLocations: true, includeCohorts: true,
            includeParticipants: typeof params.programId === "string" && Boolean(params.programId.trim()) });
    } catch (error) {
        if (!(error instanceof Error) || error.message !== MVP_SUPPRESSION_REASON) throw error;
        return <main className="mx-auto max-w-7xl px-6 py-6">
            <AdminTopTabs current="mvp" showInsights isManager showMvp />
            <section className="panel mt-6 p-6" role="status">
                <h1 className="text-2xl font-semibold text-ink">Results withheld for privacy</h1>
                <p className="my-3">{MVP_SUPPRESSION_REASON} Clear the location filter to broaden the selection.</p>
                <Link className="underline" href="/dashboard/admin/mvp">Clear filters</Link>
            </section>
        </main>;
    }
    // The workspace needs aggregates, not learner-level check-in evidence.
    const data = { ...loaded, checkInEvaluations: undefined };
    const overviewSnapshot = (await overviewPromise) ?? buildMvpOverviewSnapshot(loaded);
    return (
        <main className="mx-auto w-full max-w-7xl px-6 py-6">
            <AdminTopTabs current="mvp" showInsights isManager showMvp />
            <WorkspaceLayout>
                <MvpOverview key={context.userId} data={data} initialSnapshot={overviewSnapshot} navigation={<WorkspaceLink active="impact" />} />
            </WorkspaceLayout>
        </main>
    );
}
