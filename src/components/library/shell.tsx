import Link from "next/link";
import { ArrowLeft } from "@phosphor-icons/react/dist/ssr";
import { BccSiteHeader } from "@/components/events/bcc-site-header";
import { BccAppHeader } from "@/components/bcc/app-header";
import { BccHero } from "@/components/bcc/hero";
import { bccFontClass } from "@/components/events/bcc-font";

// Page frame for every Library route: the BCC header with the Library tab open, a hero with
// title (and a back link on part pages), then the content. Same skin as the Events pages.
export async function LibraryShell({
  signedIn,
  title,
  intro,
  back,
  compact = false,
  wide = false,
  children,
}: {
  signedIn: boolean;
  title: string;
  intro?: React.ReactNode;
  /** Part pages: one plain way back to the series, in place of the breadcrumb. */
  back?: { title: string; href: string };
  /** Shorter hero, for pages worked beside another window (Code Along steps). */
  compact?: boolean;
  /** Video pages with a steps panel: body up to 90rem so the player gets the extra room. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div data-events-directory data-events-skin="bcc" {...(signedIn ? { "data-bcc-col-page": "" } : {})} className={`min-h-screen bg-white text-ink ${bccFontClass}`}>
      {signedIn ? <BccAppHeader /> : <BccSiteHeader signedIn={false} library current={back ? "dashboard" : "library"} />}
      <BccHero
        title={title}
        intro={intro}
        compact={compact}
        back={
          back ? (
            <Link
              href={back.href}
              data-library-back
              className="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-ink underline decoration-black/30 underline-offset-4 hover:text-[var(--primary)] hover:decoration-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
            >
              <ArrowLeft size={18} weight="bold" aria-hidden="true" />
              {back.title}
            </Link>
          ) : null
        }
      />
      <main className={`mx-auto w-full ${wide ? "max-w-[90rem]" : "max-w-7xl"} px-4 pb-20 sm:px-6`}>{children}</main>
    </div>
  );
}
