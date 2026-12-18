import Link from "next/link";

const HOME_HREF = "https://www.wearebcc.org/en";
const LINK =
  "underline decoration-black/30 underline-offset-4 transition-colors hover:text-[var(--primary)] hover:decoration-[var(--primary)] focus-visible:text-[var(--primary)]";
const NAV = "font-mono text-sm text-black/85";

export type LibraryTrail = { series: { title: string; href: string }; part?: number };

// The one trail for Library pages, signed in or out: `Library / <series>` on the series page,
// `Library / <series> / Part N` on a part. Every Library series and part page renders it
// through here so the two can never drift. Only the index differs: its signed-out Home crumb.
export function LibraryCrumbs({ trail, index = false, signedIn = false }: { trail?: LibraryTrail; index?: boolean; signedIn?: boolean }) {
  if (trail) {
    const { series, part } = trail;
    return (
      <nav aria-label="Breadcrumb" className={NAV}>
        <ol className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <li><Link href="/library" className={LINK}>Library</Link></li>
          <li aria-hidden="true">/</li>
          <li><Link href={series.href} className={LINK} aria-current={part ? undefined : "page"}>{series.title}</Link></li>
          {part ? (
            <>
              <li aria-hidden="true">/</li>
              <li><span aria-current="page">Part {part}</span></li>
            </>
          ) : null}
        </ol>
      </nav>
    );
  }
  if (index && !signedIn) {
    return (
      <nav aria-label="Breadcrumb" className={NAV}>
        <a href={HOME_HREF} className={LINK}>Home</a> / <span aria-current="page">Library</span>
      </nav>
    );
  }
  return null;
}
