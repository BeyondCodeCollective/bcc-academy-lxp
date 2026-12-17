import Link from "next/link";

// One quiet line for signed-in learner pages on BCC hosts. The full marketing footer stays on public pages.
export function BccAppFooter() {
  return (
    <footer className="bcc-app-ftr font-mono">
      <p>© 2026 Beyond Code Collective</p>
      <nav aria-label="Legal">
        <Link href="/dashboard/help">Help</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
      </nav>
    </footer>
  );
}
