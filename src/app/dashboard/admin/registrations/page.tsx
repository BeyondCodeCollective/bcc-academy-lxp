import { redirect } from "next/navigation";

// Folded into Signups (#1472); the old URL keeps working.
export default function RegistrationsPage() {
  redirect("/dashboard/admin/landing-signups");
}
