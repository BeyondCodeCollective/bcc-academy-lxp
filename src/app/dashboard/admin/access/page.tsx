import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session";
import { canManageRoles } from "@/lib/roles";
import { listAccessGrants, listGrantablePrograms } from "../actions-access";
import { PageHeader } from "@/components/page-header";
import { accessTabs } from "../section-tabs";
import { AccessGrantsClient } from "./access-grants-client";

export const dynamic = "force-dynamic";

export default async function ProgramAccessPage() {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/");
  // Handing someone a program is a credential change — master only, same as
  // assigning roles.
  if (!canManageRoles(ctx.student?.email)) redirect("/dashboard");

  const [grants, programs] = await Promise.all([
    listAccessGrants(),
    listGrantablePrograms(),
  ]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8 sm:px-8">
      {accessTabs("access")}
      <PageHeader
        eyebrow="Access"
        title="Program access"
        subtitle="Give someone a second program without making them a super-admin. Leave the course blank for the whole program, or name one course to confine them to it. Their own program stays as it is. This only adds."
      />
      <AccessGrantsClient initial={grants} programs={programs} />
    </div>
  );
}
