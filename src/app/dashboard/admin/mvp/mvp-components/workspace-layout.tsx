import type { ReactNode } from "react";

// The Impact and Learners switcher lives on each page's heading line, so the
// layout only holds the content and the page never carries a second tab row.
export function WorkspaceLayout({ children }: { children?: ReactNode }) {
  return <div className="mt-4 min-w-0">{children}</div>;
}
