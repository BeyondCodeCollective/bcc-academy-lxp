import { LibraryCrumbs, type LibraryTrail } from "@/components/library/crumbs";
import { BccSiteHeader } from "@/components/events/bcc-site-header";
import { BccAppHeader } from "@/components/bcc/app-header";
import { bccFontClass } from "@/components/events/bcc-font";

// Page frame for every Library route: the BCC header with the Library tab open, a hero with
// breadcrumb and title, then the content. Same skin as the Events pages.
export async function LibraryShell({
  signedIn,
  title,
  intro,
  trail,
  index = false,
  compact = false,
  children,
}: {
  signedIn: boolean;
  title: string;
  intro?: string;
  /** The series (and part) this page sits under. The Library index passes nothing. */
  trail?: LibraryTrail;
  /** The Library index itself, the only page with a signed-out Home crumb. */
  index?: boolean;
  /** Shorter hero, for pages worked beside another window (Code Along steps). */
  compact?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div data-events-directory data-events-skin="bcc" className={`min-h-screen bg-white text-ink ${bccFontClass}`}>
      {signedIn ? <BccAppHeader /> : <BccSiteHeader signedIn={false} library current="library" />}
      <header data-events-directory-hero className="bg-[var(--events-hero,var(--paper-tint))] text-[var(--events-hero-ink,var(--ink))]">
        <div className={`mx-auto w-full max-w-7xl px-4 sm:px-6 ${compact ? "pt-3 pb-3 sm:pt-6 sm:pb-5" : "pt-12 pb-10 sm:pt-16 sm:pb-14"}`}>
          <LibraryCrumbs trail={trail} index={index} signedIn={signedIn} />
          <h1 data-library-title={compact ? "compact" : "series"} className={`${!trail && !(index && !signedIn) ? "" : "mt-6 sm:mt-8"} max-w-4xl font-display font-black ${compact ? "text-xl sm:text-3xl" : "text-4xl sm:text-6xl"}`}>{title}</h1>
          {intro && <p className="mt-4 max-w-xl text-base text-black/80 sm:text-lg">{intro}</p>}
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl px-4 pb-20 sm:px-6">{children}</main>
    </div>
  );
}
