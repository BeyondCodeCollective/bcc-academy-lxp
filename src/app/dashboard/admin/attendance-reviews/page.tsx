import { loadAttendanceReviewOptions } from "@/lib/mvp/attendance-review-options";
import { AttendanceReviewForm } from "./review-form";

export default async function AttendanceReviewsPage() {
  const options = await loadAttendanceReviewOptions();
  return <main className="mx-auto max-w-3xl space-y-4 p-6">
    <h1 className="text-2xl font-semibold">Attendance reviews</h1>
    <p>Submit evidence for a delivered required session. A different assigned program owner signs off before it contributes to verified attendance.</p>
    <AttendanceReviewForm options={options} />
  </main>;
}
