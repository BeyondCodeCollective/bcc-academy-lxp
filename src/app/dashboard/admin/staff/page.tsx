import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session";
import { canSwitchPrograms } from "@/lib/roles";
import { listStaffEmails } from "../actions-staff";
import { PageHeader } from "@/components/page-header";
import { StaffListClient } from "./staff-list-client";

export const dynamic = "force-dynamic";

export default async function StaffListPage() {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/");
  // Managing who counts as staff grants Lunch & Learns access and hides an
  // account from learner data — super-admin only.
  if (!canSwitchPrograms(ctx.student?.role ?? "")) redirect("/dashboard");

  const rows = await listStaffEmails();

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8 sm:px-8">
      <PageHeader
        eyebrow="Access"
        title="Staff list"
        subtitle="Staff (BGC/BCC employees) only see Lunch & Learns, never courses, and never appear in learner metrics. @wearebgc.org accounts are staff automatically. Add staff on other domains (e.g. specific @wearebcc.org employees) here."
      />
      <StaffListClient initial={rows} />
    </div>
  );
}
