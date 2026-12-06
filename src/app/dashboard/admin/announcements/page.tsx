import { redirect } from "next/navigation";

// Announcements moved onto the course page (Overview), where its rows live.
// With no course in the URL the picker is the right landing.
export default function AnnouncementsPageRedirect() {
  redirect("/dashboard/admin");
}
