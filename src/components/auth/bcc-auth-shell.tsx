import { BccSiteHeader } from "@/components/events/bcc-site-header";
import { bccFontClass } from "@/components/events/bcc-font";

// Page frame for sign-in, sign-up and the sign-in confirmation on BCC hosts: the same
// wearebcc.org header and tokens as /events and /library, so a visitor never sees a
// second look between the page they came from and the page they land on.
export function BccAuthShell({ eyebrow, children }: { eyebrow?: string; children: React.ReactNode }) {
  return (
    <div data-events-directory data-events-skin="bcc" className={`min-h-screen bg-white text-ink ${bccFontClass}`}>
      <BccSiteHeader signedIn={false} library={false} current="dashboard" />
      <main className="mx-auto w-full max-w-7xl px-4 pb-20 pt-12 sm:px-6 sm:pt-16">
        <div className="max-w-xl">
          {eyebrow && <p className="mb-4 font-mono text-sm uppercase tracking-[0.12em] text-black/85">{eyebrow}</p>}
          {children}
        </div>
      </main>
    </div>
  );
}
