// The wearebcc.org header menu, in one place. The signed-out LXP header (desktop menus and the
// phone menu) reads only this file, so the two never disagree. Source of truth is the live site
// (src/v01/content/site.ts plus its CMS header in the wearebcc.org repo): when that menu changes,
// change it here in the same sitting. Learn (live sessions and on-demand series) is the one item whose "Every session" link stays on this host.

export const SITE = "https://www.wearebcc.org";

export type NavChild = { title: string; text: string; href: string };
export type LearnSeries = { slug: string; title: string; href: string; thumb: string };
export type NavItem = { label: string; href: string; children?: NavChild[]; key?: "events"; learn?: boolean };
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
  { label: "Learn", href: "/library", key: "events", learn: true },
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

// The Learn menu, as on wearebcc.org (src/v01/content/learn.ts there). Live sessions are read from
// this app's own public events feed when the menu renders; no office hour times are shown.
export const LEARN_HOST = "https://learn.wearebcc.org";
const series = (slug: string, title: string): LearnSeries => ({ slug, title, href: `${LEARN_HOST}/library/${slug}`, thumb: `/images/learn/${slug}.jpg` });
export const LEARN = {
  live: {
    label: "Live",
    blurb: "Labs and workshops, in person and virtual.",
    empty: "Nothing on the calendar yet. New dates show up in the events list as soon as they are set.",
    every: { label: "Every session", href: "/events" } as NavLink,
    centers: { label: "Find a room near you", href: `${SITE}/en/beyond-code-centers` } as NavLink,
  },
  onDemand: {
    label: "On demand",
    blurb: "Video series you can start tonight, free.",
    stuck: { label: "Stuck? Bring it to a live session.", href: "/events" } as NavLink,
    all: { label: "All series", href: `${LEARN_HOST}/library` } as NavLink,
    series: [
      series("code-along-music", "Build a music app"),
      series("ai-engineering-github", "Coding with GitHub Copilot"),
      series("workflow-automation-servicenow", "Workflows with ServiceNow"),
      series("workflow-automation-claude-official", "Automate your work with Claude"),
      series("cybersecurity-comptia-career", "A career in IT and cybersecurity"),
      series("game-development-roblox", "Make games in Roblox Studio"),
      series("life-skills-mass", "MASS with Angel Aviles"),
    ],
  },
};

export const HOME: NavLink = { label: "Beyond Code Collective, home", href: `${SITE}/en` };
export const CAMPAIGN = "Who’s coding your future?";
export const DONATE: NavLink = { label: "Donate", href: `${SITE}/en/donate` };
export const LANGUAGES = [
  { code: "EN", lang: "en", href: `${SITE}/en`, current: true },
  { code: "ES", lang: "es", href: `${SITE}/es`, current: false },
];
export const SIGN_IN: NavLink = { label: "Sign in", href: "/login" };
export const SIGN_UP: NavLink = { label: "Sign up", href: "/signup?next=/library" };
// Direct links at the top of the open phone menu (Sign in first, as on the site).
export const QUICK_LINKS: NavLink[] = [
  SIGN_IN,
  DONATE,
  { label: "News", href: `${SITE}/en/news` },
  { label: "Contact", href: `${SITE}/en/partners#contact` },
];
