import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session";
import { isPreviewingAsStudent } from "@/lib/auth/preview-mode";
import { canManageRoles, canManageStudents, canViewInsights } from "@/lib/roles";
import { brandForHeaders } from "@/lib/programs/brand";
import { AdminBar } from "@/components/bcc/admin-bar";
import { ManageMenuProvider } from "./manage-menu-context";
import { manageGroupsFor } from "./manage-menu-items";
import { AdminNotice } from "./admin-notice";

// While a super-admin is "previewing as a student", the entire admin subtree is
// off-limits — preview must mean "treated as a student everywhere", not just
// hidden chrome. The per-page canAccessAdminPanel gates still handle real
// non-admins; this only adds the preview block, in one place for all admin pages.
// It also builds the Manage menu once, from the session, so it is the same on
// every admin page.
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await getSessionContext();
  const role = ctx?.student?.role ?? "";
  if (ctx && (await isPreviewingAsStudent(role))) {
    redirect("/dashboard");
  }
  const groups = ctx ? manageGroupsFor({ role, isMaster: canManageRoles(ctx.userEmail) }) : [];
  // The admin row is BCC only; BGC keeps its own sidebar and per-page tabs.
  const showBar = !!ctx && brandForHeaders(await headers()) === "bcc";
  return (
    <ManageMenuProvider groups={groups}>
      <div data-type-floor className="contents">
        <AdminNotice />
        {showBar ? (
          // One frame for the tab row and every admin page body: same width, same left edge,
          // so switching tabs (or a loading state) never moves the row sideways.
          <div data-admin-frame>
            <Suspense fallback={<div className="bcc-admin-bar bcc-admin-bar-pending" aria-hidden />}>
              <AdminBar isManager={canManageStudents(role)} showInsights={canViewInsights(role)} showMvp={role === "super_admin"} />
            </Suspense>
            {children}
          </div>
        ) : (
          children
        )}
      </div>
    </ManageMenuProvider>
  );
}
