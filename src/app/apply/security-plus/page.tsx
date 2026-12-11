import { requireOrgInHostBrand } from "@/lib/programs/brand-server";
import { PublicApplyForm } from "./public-apply-form";

export const dynamic = "force-dynamic";

export default async function SecurityPlusApplyPage() {
  await requireOrgInHostBrand("bcc");
  return <PublicApplyForm />;
}
