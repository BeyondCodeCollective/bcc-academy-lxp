import Link from "next/link";
import { BccSiteHeader } from "@/components/events/bcc-site-header";
import { bccFontClass } from "@/components/events/bcc-font";
import { BCC_CONTACT_URL, STAFF_WELCOME_COPY as copy, continueLabel } from "@/lib/auth/staff-welcome";

export function StaffWelcomeView({ email, target, library }: { email: string; target: string; library: boolean }) {
  return (
    <div data-events-directory data-events-skin="bcc" className={`min-h-screen bg-white text-ink ${bccFontClass}`}>
      <BccSiteHeader signedIn library={library} current="events" />
      <header data-events-directory-hero className="bg-[var(--events-hero,var(--paper-tint))] text-[var(--events-hero-ink,var(--ink))]">
        <div className="mx-auto w-full max-w-7xl px-4 pt-12 pb-10 sm:px-6 sm:pt-16 sm:pb-14">
          <p className="font-mono text-sm uppercase tracking-[0.12em] text-black/85">{copy.eyebrow}</p>
          <h1 className="mt-3 max-w-4xl font-display text-4xl font-black sm:text-6xl">{copy.heading}</h1>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl px-4 pb-20 sm:px-6">
        <div className="mt-8 max-w-xl">
          <p className="text-base leading-relaxed text-ink-soft">
            {copy.created} <span className="font-semibold text-ink break-all">{email}</span>. {copy.access}
          </p>
          <p className="mt-4 text-base leading-relaxed text-ink-soft">
            {copy.existing}{" "}
            <a href={BCC_CONTACT_URL} className="font-semibold text-ink underline underline-offset-2 hover:text-[var(--primary)]">
              {copy.contact}
            </a>
            .
          </p>
          <Link
            href={target}
            data-bcc-cta
            className="mt-8 inline-flex min-h-11 items-center bg-[var(--primary)] px-6 py-3 font-mono text-sm font-bold uppercase tracking-[0.06em] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
          >
            {continueLabel(target)}
          </Link>
        </div>
      </main>
    </div>
  );
}
