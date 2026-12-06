import { PageHeader } from "@/components/page-header";
import { loadAttendanceReviewOptions } from "@/lib/mvp/attendance-review-options";
import { AttendanceReviewForm } from "./review-form";

export default async function AttendanceReviewsPage() {
  const options = await loadAttendanceReviewOptions();
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8 sm:px-8">
      <PageHeader
        title="Attendance reviews"
        subtitle="Submit evidence for a delivered required session. A different assigned program owner signs off before it contributes to verified attendance."
      />
      <AttendanceReviewForm options={options} />
    </div>
  );
}
