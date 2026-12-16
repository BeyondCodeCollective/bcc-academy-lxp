import { LibraryCrumbs } from "@/components/library/crumbs";
import { BccSiteHeader } from "@/components/events/bcc-site-header";
import { bccFontClass } from "@/components/events/bcc-font";

// Page frame for every Library route: the BCC header with the Library tab open, a hero with
// breadcrumb and title, then the content. Same skin as the Events pages.
export async function LibraryShell({
  signedIn,
  title,
  intro,
  crumbs = [],
  children,
}: {
  signedIn: boolean;
  title: string;
  intro?: string;
  crumbs?: { label: string; href: string }[];
  children: React.ReactNode;
}) {
  return (
    <div data-events-directory data-events-skin="bcc" className={`min-h-screen bg-white text-ink ${bccFontClass}`}>
      <BccSiteHeader signedIn={signedIn} library current="library" />
      <header data-events-directory-hero className="bg-[var(--events-hero,var(--paper-tint))] text-[var(--events-hero-ink,var(--ink))]">
        <div className="mx-auto w-full max-w-7xl px-4 pt-12 pb-10 sm:px-6 sm:pt-16 sm:pb-14">
          <LibraryCrumbs crumbs={crumbs} />
          <h1 className="mt-3 max-w-4xl font-display text-4xl font-black sm:text-6xl">{title}</h1>
          {intro && <p className="mt-4 max-w-xl text-base text-black/80 sm:text-lg">{intro}</p>}
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl px-4 pb-20 sm:px-6">{children}</main>
    </div>
  );
}
