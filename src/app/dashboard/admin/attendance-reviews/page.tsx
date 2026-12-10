import { redirect } from "next/navigation";

// Retired (#1481, audit F14): nothing linked here and it had no views. The
// review form still lives on the MVP learner evidence panel, and the data and
// the actions that write it are untouched.
export default function AttendanceReviewsPage() {
  redirect("/dashboard/admin");
}
