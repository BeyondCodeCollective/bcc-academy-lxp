import Link from "next/link";
import { ArrowLeft } from "@phosphor-icons/react/dist/ssr";
import { BccSiteHeader } from "@/components/events/bcc-site-header";
import { BccAppHeader } from "@/components/bcc/app-header";
import { bccFontClass } from "@/components/events/bcc-font";

// Page frame for every Library route: the BCC header with the Library tab open, a hero with
// title (and a back link on part pages), then the content. Same skin as the Events pages.
export async function LibraryShell({
  signedIn,
  title,
  intro,
  back,
  compact = false,
  children,
}: {
  signedIn: boolean;
  title: string;
  intro?: string;
  /** Part pages: one plain way back to the series, in place of the breadcrumb. */
  back?: { title: string; href: string };
  /** Shorter hero, for pages worked beside another window (Code Along steps). */
  compact?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div data-events-directory data-events-skin="bcc" {...(signedIn ? { "data-bcc-col-page": "" } : {})} className={`min-h-screen bg-white text-ink ${bccFontClass}`}>
      {signedIn ? <BccAppHeader /> : <BccSiteHeader signedIn={false} library current="library" />}
      <header data-events-directory-hero className="bg-[var(--events-hero,var(--paper-tint))] text-[var(--events-hero-ink,var(--ink))]">
        <div className={`mx-auto w-full max-w-7xl px-4 sm:px-6 ${compact ? "pt-3 pb-3 sm:pt-6 sm:pb-5" : "pt-8 pb-6 sm:pt-10 sm:pb-8"}`}>
          {back ? (
            <Link
              href={back.href}
              data-library-back
              className="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-ink underline decoration-black/30 underline-offset-4 hover:text-[var(--primary)] hover:decoration-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
            >
              <ArrowLeft size={18} weight="bold" aria-hidden="true" />
              {back.title}
            </Link>
          ) : null}
          <h1 data-library-title={compact ? "compact" : "series"} className={`${back ? "mt-2 sm:mt-4" : ""} max-w-4xl font-display font-black ${compact ? "text-xl sm:text-3xl" : "text-4xl sm:text-6xl"}`}>{title}</h1>
          {intro && <p className="mt-4 max-w-xl text-base text-black/80 sm:text-lg">{intro}</p>}
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl px-4 pb-20 sm:px-6">{children}</main>
    </div>
  );
}
