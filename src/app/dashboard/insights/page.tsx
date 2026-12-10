import { redirect } from "next/navigation";

// The Overview moved to the top of Admin > Analytics. This route only
// redirects so old bookmarks and links keep working. Role rules are enforced
// by the admin page, so nobody gains access through here.
export default function InsightsRedirect() {
  redirect("/dashboard/admin?tab=analytics");
}
