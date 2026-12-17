"use client";

import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";
import { BccSiteHeader } from "@/components/events/bcc-site-header";
import { bccFontClass } from "@/components/events/bcc-font";

// The Library only runs on the BCC learn host, so its error page always wears the BCC skin: the
// site header with the Library tab open, never the LXP sidebar.
export default function LibraryError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[library-error]", error);
    Sentry.captureException(error);
  }, [error]);

  return (
    <div data-events-skin="bcc" className={`flex min-h-screen flex-col bg-white text-ink ${bccFontClass}`}>
      <BccSiteHeader signedIn library current="library" />
      <main data-error-view className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="mx-auto max-w-md text-center">
          <p className="mb-4 font-mono text-micro uppercase tracking-[0.18em] text-ink-faint">Something went wrong</p>
          <h1 className="mb-3 font-display text-3xl font-black">We hit a snag</h1>
          <p className="mb-6 text-sm leading-relaxed text-ink-soft">
            The Library couldn&apos;t load. Try again, it&apos;s usually temporary.
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              onClick={reset}
              className="err-primary inline-flex items-center gap-2 bg-ink px-5 py-2.5 text-sm font-semibold text-paper transition-colors"
            >
              Try again
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- hard navigation is intentional here */}
            <a
              href="/dashboard"
              className="err-secondary inline-flex items-center gap-2 border border-rule px-5 py-2.5 text-sm font-semibold text-ink transition-colors"
            >
              Back to my courses
            </a>
          </div>
        </div>
      </main>
    </div>
  );
}
