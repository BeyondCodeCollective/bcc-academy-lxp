import { BccAuthLinks } from "@/components/events/bcc-auth-links";
import { ArrowRight, CaretDown } from "@phosphor-icons/react/dist/ssr";
import { BccMobileMenu } from "@/components/events/bcc-mobile-menu";
import { CAMPAIGN, DONATE, HOME, LEARN_PAGE, OTHER_LANGUAGE, NAV } from "@/lib/bcc-site-nav";

// The wearebcc.org header (src/v01/sections/Header.tsx there): yellow bar, then logo, nav with
// hover menus, EN | ES, Sign in and the ink Sign up button; a Menu button on phones. Every label
// and link comes from src/lib/bcc-site-nav.ts. Styles live in globals.css under
// [data-events-skin="bcc"] (.bcc-hdr-*), read from the same token values as the site.

type Current = "events" | "library" | "dashboard";

const isLearn = (href: string) => href === LEARN_PAGE;

function LanguageLink({ className }: { className: string }) {
  return (
    <a href={OTHER_LANGUAGE.href} lang={OTHER_LANGUAGE.lang} hrefLang={OTHER_LANGUAGE.lang} aria-label={OTHER_LANGUAGE.ariaLabel} className={`${className} font-mono`}>
      {OTHER_LANGUAGE.label}
    </a>
  );
}

// Events pages sit under Learn: Learn is the underlined section there. The other items are wearebcc.org links.
export function BccSiteHeader({ current }: { signedIn?: boolean; current?: Current }) {
  return (
    <>
      <div className="bcc-hdr-utility">
        <span className="bcc-hdr-campaign font-mono">{CAMPAIGN}</span>
        <a href={DONATE.href} className="bcc-hdr-donate">
          <span className="bcc-hdr-pill font-mono">
            {DONATE.label} <ArrowRight size={14} weight="bold" aria-hidden="true" />
          </span>
        </a>
        <LanguageLink className="bcc-hdr-utilang" />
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
                <li key={n.label} className="bcc-hdr-item">
                  <a href={n.href} aria-haspopup={n.children ? "true" : undefined} aria-current={current === "events" && isLearn(n.href) ? "page" : undefined} className="bcc-hdr-link">
                    {n.label}
                    {n.children && <CaretDown size={12} weight="bold" aria-hidden="true" className="bcc-hdr-caret" />}
                  </a>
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
            <BccAuthLinks />
            <BccMobileMenu />
          </div>
        </div>
      </header>
    </>
  );
}
