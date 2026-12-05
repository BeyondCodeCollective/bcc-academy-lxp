import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session";
import { canAccessAdminPanel } from "@/lib/roles";
import { isPreviewingAsStudent } from "@/lib/auth/preview-mode";

// The standalone Courses catalog was an admin-only second list of the same
// courses as the admin home, so this route forwards to the single course hub.
// Anyone who cannot open the admin panel (students, or staff previewing as a
// student) goes straight home: sending them via /dashboard/admin costs an
// extra hop before it bounces them there anyway.
export default async function CoursesIndexPage() {
  const ctx = await getSessionContext();
  const role = ctx?.student?.role ?? "";
  if (!canAccessAdminPanel(role) || (await isPreviewingAsStudent(role))) {
    redirect("/dashboard");
  }
  redirect("/dashboard/admin");
}
