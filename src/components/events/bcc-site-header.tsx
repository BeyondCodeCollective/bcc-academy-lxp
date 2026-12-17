import Link from "next/link";
import { ArrowRight, CaretDown } from "@phosphor-icons/react/dist/ssr";

// The wearebcc.org header (src/v01/sections/Header.tsx there): yellow bar,
// then logo, nav with hover menus and the ink button. Labels and
// routes are copied from that site's content/site.ts. The site's EN | ES switch
// is left out because the LXP has no Spanish pages, and its "Sign up" button
// is "Sign in" here. Styles live in globals.css under [data-events-skin="bcc"]
// (.bcc-hdr-*), read from the same token values as the site.

const SITE = "https://www.wearebcc.org";

type Item = { label: string; href: string; children?: { title: string; text: string; href: string }[]; current?: boolean };

const NAV: Item[] = [
  {
    label: "Programs",
    href: `${SITE}/en#programs`,
    children: [
      { title: "Beyond Ready", text: "8 weeks to work with AI in any role", href: `${SITE}/en/field-ready` },
      { title: "Beyond Centers", text: "Learn in person, every generation", href: `${SITE}/en/beyond-code-centers` },
      { title: "Beyond the Game", text: "For athletes moving into tech", href: `${SITE}/en/beyond-the-game` },
      { title: "Beyond the Music", text: "For artists and music professionals", href: `${SITE}/en/beyond-the-music` },
      { title: "Code Along Beyond", text: "Free video lessons on YouTube", href: `${SITE}/en/code-along` },
    ],
  },
  { label: "Events", href: "/events" },
  { label: "Impact", href: `${SITE}/en/impact-report` },
  {
    label: "About",
    href: `${SITE}/en/about`,
    children: [
      { title: "Our story", text: "Why we exist and what we do", href: `${SITE}/en/about` },
      { title: "Team", text: "The people behind Beyond Code", href: `${SITE}/en/about#team` },
      { title: "Impact", text: "Results so far", href: `${SITE}/en/impact-report` },
      { title: "News", text: "Stories, updates and press", href: `${SITE}/en/news` },
      { title: "Volunteer", text: "Mentor, teach or help at an event", href: `${SITE}/en/volunteer` },
      { title: "Contact", text: "Phone, email and mailing address", href: `${SITE}/en/partners#contact` },
    ],
  },
  { label: "Hire & partner", href: `${SITE}/en/partners` },
];

// `current` marks the open tab. The Library tab shows only to people allowed to see it (admins until launch).
export function BccSiteHeader({ signedIn, library = false, current = "events" }: { signedIn: boolean; library?: boolean; current?: "events" | "library" | "dashboard" }) {
  const nav: Item[] = NAV.flatMap((n) => [
    { ...n, current: n.label === "Events" && current === "events" },
    ...(n.label === "Events" && library ? [{ label: "Library", href: "/library", current: current === "library" }] : []),
  ]);
  const accountHref = signedIn ? "/dashboard" : "/login";
  const accountLabel = signedIn ? "My dashboard" : "Sign in";
  return (
    <>
      <div className="bcc-hdr-utility">
        <span className="bcc-hdr-campaign">Who’s coding your future?</span>
        <a href={`${SITE}/en/donate`} className="bcc-hdr-donate">
          <span className="bcc-hdr-pill">
            Donate <ArrowRight size={14} weight="bold" aria-hidden="true" />
          </span>
        </a>
      </div>
      <header className="bcc-hdr">
        <div className="bcc-hdr-bar">
          <a href={`${SITE}/en`} aria-label="Beyond Code Collective, home" className="bcc-hdr-logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/bcc-logo-horizontal.svg" alt="" width={1047} height={84} />
          </a>
          <nav aria-label="Primary" className="bcc-hdr-nav font-mono">
            <ul>
              {nav.map((n) => (
                <li key={n.label} className="bcc-hdr-item">
                  <a href={n.href} aria-current={n.current ? "page" : undefined} className="bcc-hdr-link">
                    {n.label}
                    {n.children && <CaretDown size={14} weight="bold" aria-hidden="true" className="bcc-hdr-caret" />}
                  </a>
                  {n.children && (
                    <ul className="bcc-hdr-menu">
                      {n.children.map((c) => (
                        <li key={c.title}>
                          <a href={c.href} className="bcc-hdr-menulink">
                            <span className="bcc-hdr-menutitle">{c.title}</span>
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
            <Link href={accountHref} data-bcc-cta className="bcc-hdr-cta">
              {accountLabel}
            </Link>
          </div>
        </div>
        <nav aria-label="Sections" className="bcc-hdr-sub font-mono">
          <ul>
            <li><a href={`${SITE}/en#programs`}>Programs</a></li>
            <li><Link href="/events" aria-current={current === "events" ? "page" : undefined}>Events</Link></li>
            {library && (
              <li><Link href="/library" aria-current={current === "library" ? "page" : undefined}>Library</Link></li>
            )}
            <li><a href={`${SITE}/en/impact-report`}>Impact</a></li>
            <li><a href={`${SITE}/en/about`}>About</a></li>
          </ul>
        </nav>
      </header>
    </>
  );
}
