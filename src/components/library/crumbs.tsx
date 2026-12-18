import Link from "next/link";

const HOME_HREF = "https://www.wearebcc.org/en";
const LINK =
  "underline decoration-black/30 underline-offset-4 transition-colors hover:text-[var(--primary)] hover:decoration-[var(--primary)] focus-visible:text-[var(--primary)]";

// Breadcrumb trail for Library pages. Every crumb but the current page is a link; Home matches the
// BCC site header logo (the marketing site), Library is /library, series crumbs come from `crumbs`.
export function LibraryCrumbs({ crumbs = [], signedIn = false }: { crumbs?: { label: string; href: string }[]; signedIn?: boolean }) {
  // Signed in: no corporate Home and never a crumb that repeats a header tab (My courses, Library).
  // The index needs no trail; deeper pages get a short "Library / ..." trail, the one place a
  // header tab adds depth because it is followed by a series or part.
  if (signedIn) {
    if (crumbs.length === 0) return null;
    return (
      <nav aria-label="Breadcrumb" className="font-mono text-sm text-black/85">
        <Link href="/library" className={LINK}>Library</Link>
        {crumbs.map((c, i) => (
          <span key={c.href}>
            {" / "}
            {i === crumbs.length - 1 ? <span aria-current="page">{c.label}</span> : <Link href={c.href} className={LINK}>{c.label}</Link>}
          </span>
        ))}
      </nav>
    );
  }
  return (
    <nav aria-label="Breadcrumb" className="font-mono text-sm text-black/85">
      <a href={HOME_HREF} className={LINK}>Home</a> /{" "}
      {crumbs.length === 0 ? (
        <span aria-current="page">Library</span>
      ) : (
        <>
          <Link href="/library" className={LINK}>Library</Link>
          {crumbs.map((c, i) => (
            <span key={c.href}>
              {" / "}
              {i === crumbs.length - 1 ? <span aria-current="page">{c.label}</span> : <Link href={c.href} className={LINK}>{c.label}</Link>}
            </span>
          ))}
        </>
      )}
    </nav>
  );
}
