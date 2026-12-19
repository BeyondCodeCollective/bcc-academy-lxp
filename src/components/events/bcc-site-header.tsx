import Link from "next/link";
import { ArrowRight, CaretDown } from "@phosphor-icons/react/dist/ssr";
import { BccLearnPanel } from "@/components/events/bcc-learn-panel";
import { BccMobileMenu } from "@/components/events/bcc-mobile-menu";
import { CAMPAIGN, DONATE, HOME, LANGUAGES, NAV, SIGN_IN, SIGN_UP } from "@/lib/bcc-site-nav";

// The wearebcc.org header (src/v01/sections/Header.tsx there): yellow bar, then logo, nav with
// hover menus, EN | ES, Sign in and the ink Sign up button; a Menu button on phones. Every label
// and link comes from src/lib/bcc-site-nav.ts. Styles live in globals.css under
// [data-events-skin="bcc"] (.bcc-hdr-*), read from the same token values as the site.

type Current = "events" | "library" | "dashboard";

function Languages({ className, linkClass }: { className: string; linkClass: string }) {
  return (
    <div className={`${className} font-mono`} role="group" aria-label="Language">
      {LANGUAGES.map((l, i) => (
        <span key={l.code}>
          {i > 0 && <span aria-hidden="true" className="bcc-hdr-divider">|</span>}
          <a href={l.href} lang={l.lang} hrefLang={l.current ? undefined : l.lang} aria-current={l.current ? "true" : undefined} className={linkClass}>
            {l.code}
          </a>
        </span>
      ))}
    </div>
  );
}

// `current` marks the open tab: only Events lives on this host, so only it can be underlined.
export function BccSiteHeader({ current = "events" }: { signedIn?: boolean; current?: Current }) {
  return (
    <>
      <div className="bcc-hdr-utility">
        <Languages className="bcc-hdr-utilang" linkClass="bcc-hdr-utilink" />
        <span className="bcc-hdr-campaign font-mono">{CAMPAIGN}</span>
        <a href={DONATE.href} className="bcc-hdr-donate">
          <span className="bcc-hdr-pill font-mono">
            {DONATE.label} <ArrowRight size={14} weight="bold" aria-hidden="true" />
          </span>
        </a>
      </div>
      <header className="bcc-hdr">
        <div className="bcc-hdr-bar">
          <a href={HOME.href} aria-label={HOME.label} className="bcc-hdr-logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/bcc-logo-horizontal.svg" alt="" width={1047} height={84} />
          </a>
          <nav aria-label="Primary" className="bcc-hdr-nav font-mono">
            <ul>
              {NAV.map((n) => (
                <li key={n.label} className={`bcc-hdr-item${n.learn ? " bcc-hdr-wide" : ""}`}>
                  <a href={n.href} aria-haspopup={n.children || n.learn ? "true" : undefined} aria-current={n.key === "events" && (current === "events" || current === "library") ? "page" : n.key === current ? "page" : undefined} className="bcc-hdr-link">
                    {n.label}
                    {(n.children || n.learn) && <CaretDown size={12} weight="bold" aria-hidden="true" className="bcc-hdr-caret" />}
                  </a>
                  {n.learn && (
                    <div className="bcc-hdr-mega">
                      <BccLearnPanel />
                    </div>
                  )}
                  {n.children && (
                    <ul className="bcc-hdr-menu">
                      {n.children.map((c) => (
                        <li key={c.title}>
                          <a href={c.href} className="bcc-hdr-menulink">
                            <span className="bcc-hdr-menutitle font-display">{c.title}</span>
                            <span className="bcc-hdr-menutext">{c.text}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </nav>
          <div className="bcc-hdr-actions">
            <Languages className="bcc-hdr-langs" linkClass="bcc-hdr-lang" />
            <Link href={SIGN_IN.href} className="bcc-hdr-signin font-mono">
              {SIGN_IN.label}
            </Link>
            <Link href={SIGN_UP.href} data-bcc-cta className="bcc-hdr-cta">
              {SIGN_UP.label}
            </Link>
            <BccMobileMenu />
          </div>
        </div>
      </header>
    </>
  );
}
