// Short, hand-written admin how-tos. The assistant picks from this list and
// never invents a screen or a link: every `href` here is a real admin route.

export type HowTo = { id: string; title: string; keywords: string[]; steps: string[]; href: string; linkLabel: string };

export const HOWTOS: HowTo[] = [
  {
    id: "add-course",
    title: "Add a course or cohort",
    keywords: ["cohort", "course", "new course", "create course", "track", "start a class"],
    steps: [
      "Open the new course screen.",
      "Paste a link or description, or fill it in by hand.",
      "Review the draft, set the first session date, then create it.",
      "Add the learners afterwards with Add people.",
    ],
    href: "/dashboard/admin/programs/new",
    linkLabel: "Go to New course",
  },
  {
    id: "add-people",
    title: "Add or invite learners",
    keywords: ["invite", "add people", "add learner", "allowlist", "enroll", "sign up", "roster"],
    steps: [
      "Open the People tab.",
      "Choose Add people and pick the course.",
      "Paste the emails. They can sign up as soon as they are on the list.",
    ],
    href: "/dashboard/admin?tab=students",
    linkLabel: "Go to People",
  },
  {
    id: "announcement",
    title: "Post an announcement",
    keywords: ["announcement", "announce", "message learners", "notice", "news"],
    steps: ["Open Announcements.", "Write the message and pick who sees it.", "Publish it."],
    href: "/dashboard/admin/announcements",
    linkLabel: "Go to Announcements",
  },
  {
    id: "locations",
    title: "See where learners are located",
    keywords: ["location", "map", "state", "where are", "zip"],
    steps: ["Open Locations.", "Learner counts are grouped by state, from the ZIP codes people gave us."],
    href: "/dashboard/admin/locations",
    linkLabel: "Go to Locations",
  },
  {
    id: "survey-results",
    title: "Read survey results",
    keywords: ["survey", "feedback", "responses", "exit survey", "what learners say"],
    steps: ["Open the Analytics tab.", "Choose the survey view to see results by cohort."],
    href: "/dashboard/admin?tab=insights",
    linkLabel: "Go to survey results",
  },
  {
    id: "platform-health",
    title: "Check platform health",
    keywords: ["health", "broken", "sentinel", "audit", "problem"],
    steps: ["Open Platform health.", "Each check shows pass or fail, with a one-click fix where one exists."],
    href: "/dashboard/admin/health",
    linkLabel: "Go to Platform health",
  },
];

export function matchHowTos(topic: string): HowTo[] {
  const t = topic.toLowerCase();
  const scored = HOWTOS.map((h) => ({
    h,
    score: h.keywords.filter((k) => t.includes(k)).length + (t.includes(h.title.toLowerCase()) ? 2 : 0),
  }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, 2).map((x) => x.h);
}
