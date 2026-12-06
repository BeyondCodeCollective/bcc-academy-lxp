import { redirect } from "next/navigation";

// The course list moved onto the admin home Courses tab (#1484). One hop.
export default function ProgramsListPage() {
  redirect("/dashboard/admin");
}
