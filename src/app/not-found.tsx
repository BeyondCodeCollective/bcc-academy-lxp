import Link from "next/link";
import { headers } from "next/headers";
import { brandForHeaders } from "@/lib/programs/brand";
import { BccSiteHeader } from "@/components/events/bcc-site-header";
import { BccSiteFooter } from "@/components/events/bcc-site-footer";
import { bccFontClass } from "@/components/events/bcc-font";
import { BccAppHeader } from "@/components/bcc/app-header";
import { createClient } from "@/lib/supabase/server";

export default async function NotFound() {
  if (brandForHeaders(await headers()) === "bcc") {
    const { data } = await (await createClient()).auth.getClaims().catch(() => ({ data: null }));
    const signedIn = Boolean(data?.claims?.sub);
    return (
      <div data-events-skin="bcc" className={`flex min-h-screen flex-col bg-[var(--bcc-cream)] text-black ${bccFontClass}`}>
        {signedIn ? <BccAppHeader /> : <BccSiteHeader signedIn={false} current="dashboard" />}
        <section className="flex-1 border-b border-black">
          <div className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 sm:py-24">
            <p className="font-mono text-sm uppercase tracking-[0.12em] text-black/70">404</p>
            <h1 className="mt-3 max-w-3xl font-display text-4xl font-black sm:text-6xl">That page is not here</h1>
            <p className="mt-4 max-w-xl text-base text-black/80 sm:text-lg">
              The link may be old, or the page may have moved. Head back and pick up where you left off.
            </p>
            <Link href={signedIn ? "/dashboard" : "/"} data-bcc-cta className="bcc-hdr-cta mt-8 inline-flex">
              {signedIn ? "Go to my courses" : "Back to home"}
            </Link>
          </div>
        </section>
        <BccSiteFooter />
      </div>
    );
  }
  return (
    <div className="flex min-h-screen items-center justify-center bg-paper px-4">
      <div className="mx-auto max-w-md text-center">
        <p className="text-micro font-mono uppercase tracking-[0.18em] text-ink-faint mb-4">
          404
        </p>
        <h1 className="text-2xl font-bold text-ink mb-3">
          Page not found
        </h1>
        <p className="text-sm text-ink-soft mb-6 leading-relaxed">
          The page you&apos;re looking for doesn&apos;t exist or has been moved.
        </p>
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-lg bg-ink px-5 py-2.5 text-sm font-semibold text-paper transition-colors hover:bg-ink-soft"
        >
          Back to home
        </Link>
      </div>
    </div>
  );
}
