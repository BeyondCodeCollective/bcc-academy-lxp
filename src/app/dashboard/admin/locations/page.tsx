import { redirect } from "next/navigation";

// Participant locations is now a block inside Analytics.
export default function LocationsPageRedirect() {
  redirect("/dashboard/admin?tab=analytics");
}
