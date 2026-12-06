import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session";
import { isPreviewingAsStudent } from "@/lib/auth/preview-mode";
import { canManageRoles } from "@/lib/roles";
import { getProgram } from "@/lib/programs/server";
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
  const program = ctx ? await getProgram() : null;
  const groups = ctx
    ? manageGroupsFor({ role, isMaster: canManageRoles(ctx.userEmail) }, program?.slug)
    : [];
  return (
    <ManageMenuProvider groups={groups}>
      <AdminNotice />
      {children}
    </ManageMenuProvider>
  );
}
