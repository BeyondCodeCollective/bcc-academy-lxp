import { Suspense } from "react";
import { TopBarShell } from "@/components/dashboard-topbar-shell";

// The compact signed-in BCC header (logo, My courses, Library, Events, account menu) for pages
// outside the dashboard layout: Library and event landing pages. `contents` keeps the sticky
// header sticking to the page, not to this wrapper. data-bcc-flat keeps the account menu on phones,
// since these pages have no mobile bar.
export function BccAppHeader() {
  return (
    <div data-bcc-learner data-bcc-flat className="contents">
      <Suspense fallback={<div className="bcc-app-hdr-bar" aria-hidden />}>
        <TopBarShell bcc />
      </Suspense>
    </div>
  );
}
