import { redirect } from "next/navigation";

// Resources moved onto the course page (Overview), shown once a course has some.
export default function ResourcesPageRedirect() {
  redirect("/dashboard/admin");
}
