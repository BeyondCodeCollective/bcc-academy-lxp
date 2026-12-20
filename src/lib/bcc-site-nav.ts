// The wearebcc.org header menu, in one place. The signed-out LXP header (desktop menus and the
// phone menu) reads only this file, so the two never disagree. Source of truth is the live site
// (src/v01/content/site.ts plus its CMS header in the wearebcc.org repo): when that menu changes,
// change it here in the same sitting. Learn is this host's own front page.

export const SITE = "https://www.wearebcc.org";
/** The one Learn page: learn.wearebcc.org/, live sessions then video series. Same-host paths, so links never leave the host they are on. */
export const LEARN_PAGE = "/";
/** The Live section of the Learn page: BCC's only events list. */
export const LEARN_LIVE = "/#live";
/** The On-demand section of the Learn page: BCC's only list of video series. */
export const LEARN_ON_DEMAND = "/#on-demand";

export type NavChild = { title: string; text: string; href: string };
export type NavItem = { label: string; href: string; children?: NavChild[] };
export type NavLink = { label: string; href: string };

export const NAV: NavItem[] = [
  {
    label: "Programs",
    href: `${SITE}/en#programs`,
    children: [
      { title: "Code Along Beyond", text: "Free video lessons on YouTube", href: `${SITE}/en/code-along` },
      { title: "Field Ready", text: "8 weeks to work with AI in any role", href: `${SITE}/en/field-ready` },
      { title: "Beyond Centers", text: "Learn in person, every generation", href: `${SITE}/en/beyond-code-centers` },
      { title: "Beyond the Game", text: "For athletes moving into tech", href: `${SITE}/en/beyond-the-game` },
      { title: "Beyond the Music", text: "For artists and music professionals", href: `${SITE}/en/beyond-the-music` },
    ],
  },
  { label: "Learn", href: LEARN_PAGE },
  { label: "Impact", href: `${SITE}/en/impact-report` },
  {
    label: "About",
    href: `${SITE}/en/about`,
    children: [
      { title: "Our story", text: "Why we exist and what we do", href: `${SITE}/en/about` },
      { title: "Team", text: "The people behind Beyond Code", href: `${SITE}/en/about#team` },
      { title: "Impact", text: "Results so far", href: `${SITE}/en/impact-report` },
      { title: "News", text: "Stories, updates and press", href: `${SITE}/en/news` },
      { title: "Contact", text: "Phone, email and mailing address", href: `${SITE}/en/partners#contact` },
    ],
  },
  { label: "Hire & partner", href: `${SITE}/en/partners` },
];

/** The logo stays on this host: the Learn page. */
export const HOME: NavLink = { label: "Beyond Code Collective, home", href: LEARN_PAGE };
export const CAMPAIGN = "Who’s coding your future?";
export const DONATE: NavLink = { label: "Donate", href: `${SITE}/en/donate` };
/** One link to the other language, named in that language. The site is English here, so it offers Spanish. */
export const OTHER_LANGUAGE = { label: "Español", lang: "es", href: `${SITE}/es`, ariaLabel: "Ver este sitio en español" };
export const SIGN_IN: NavLink = { label: "Sign in", href: "/login" };
export const SIGN_UP: NavLink = { label: "Sign up", href: "/signup" };
// Direct links at the top of the open phone menu (Sign in first, as on the site).
export const QUICK_LINKS: NavLink[] = [
  SIGN_IN,
  DONATE,
  { label: "News", href: `${SITE}/en/news` },
  { label: "Contact", href: `${SITE}/en/partners#contact` },
];
