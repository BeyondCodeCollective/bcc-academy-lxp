import { redirect } from "next/navigation";

export default function SurveysDashboardPage() {
  redirect("/dashboard/admin?tab=insights");
}
