import Link from "next/link";
import { LEARN_LIVE } from "@/lib/bcc-site-nav";

const SITE = "https://www.wearebcc.org";

// The wearebcc.org footer, trimmed for the learner pages: logo, the same section links as the header,
// then the legal line. Styled under [data-events-skin="bcc"] (.bcc-ftr-*) in globals.css.
export function BccSiteFooter() {
  return (
    <footer className="bcc-ftr">
      <div className="bcc-ftr-inner">
        <a href={`${SITE}/en`} aria-label="Beyond Code Collective, home" className="bcc-ftr-logo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/bcc-logo-horizontal.svg" alt="" width={1047} height={84} />
        </a>
        <nav aria-label="Footer" className="bcc-ftr-nav font-mono">
          <a href={`${SITE}/en#programs`}>Programs</a>
          <a href={LEARN_LIVE}>Events</a>
          <a href={`${SITE}/en/impact-report`}>Impact</a>
          <a href={`${SITE}/en/about`}>About</a>
          <Link href="/dashboard/help">Help</Link>
        </nav>
      </div>
      <div className="bcc-ftr-legal font-mono">
        <p>© 2026 Beyond Code Collective</p>
        <nav aria-label="Legal">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
      </div>
    </footer>
  );
}
