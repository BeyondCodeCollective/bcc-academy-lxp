import Link from "next/link";

const HOME_HREF = "https://www.wearebcc.org/en";
const LINK =
  "underline decoration-black/30 underline-offset-4 transition-colors hover:text-[var(--primary)] hover:decoration-[var(--primary)] focus-visible:text-[var(--primary)]";

// Trail for Library pages. The header already carries the Library tab (and the logo), so a trail
// never repeats it: the index shows its public Home crumb only when signed out, a series page
// shows nothing, and an episode shows one back link to its series.
export function LibraryCrumbs({ back, index = false, signedIn = false }: { back?: { label: string; href: string }; index?: boolean; signedIn?: boolean }) {
  if (back) {
    return (
      <nav aria-label="Breadcrumb" className="font-mono text-sm text-black/85">
        <Link href={back.href} className={LINK}>{"\u2190 "}{back.label}</Link>
      </nav>
    );
  }
  if (index && !signedIn) {
    return (
      <nav aria-label="Breadcrumb" className="font-mono text-sm text-black/85">
        <a href={HOME_HREF} className={LINK}>Home</a> / <span aria-current="page">Library</span>
      </nav>
    );
  }
  return null;
}
