import { redirect } from "next/navigation";

// Old bookmarks land on the Insights tab in one hop.
export default function AllSurveysRedirect() {
  redirect("/dashboard/admin?tab=insights");
}
