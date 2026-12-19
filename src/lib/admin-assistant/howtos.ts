// Short, hand-written admin how-tos. The assistant picks from this list and
// never invents a screen or a link: every `href` here is a real admin route,
// and an empty `href` means there is no screen for it (the steps say so).
// Course sections open at /dashboard/admin?tab=<course>&view=<section>.

export type HowTo = { id: string; title: string; keywords: string[]; steps: string[]; href: string; linkLabel: string };

const COURSES = "/dashboard/admin";

export const HOWTOS: HowTo[] = [
  {
    id: "add-course",
    title: "Add a course or cohort",
    keywords: ["cohort", "course", "new course", "create course", "track", "start a class", "set up a course", "draft course", "new session"],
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
    id: "edit-course",
    title: "Change a course (dates, schedule, details)",
    keywords: ["edit course", "change course", "start date", "schedule", "fix schedule", "course dates", "rename course", "office hours", "session date"],
    steps: [
      "Open Courses and pick the course.",
      "The Overview section at the top holds the name, start date and details. Curriculum holds the weekly sessions and dates.",
      "Save each section after you change it.",
    ],
    href: COURSES,
    linkLabel: "Go to Courses",
  },
  {
    id: "add-people",
    title: "Add or invite learners",
    keywords: ["invite", "add people", "add learner", "allowlist", "enroll", "sign up", "roster", "add a person", "add someone", "get them logins", "invite list"],
    steps: [
      "Open the People tab.",
      "Choose Add people and pick the course.",
      "Paste the emails. They can sign up as soon as they are on the list.",
    ],
    href: "/dashboard/admin?tab=students",
    linkLabel: "Go to People",
  },
  {
    id: "send-invite-link",
    title: "Get a stuck learner in with an invite link",
    keywords: ["cannot log in", "can't log in", "login", "log in", "no email", "never got", "didn't get", "confirmation email", "magic link", "locked out", "invite link", "access logins"],
    steps: [
      "Ask me about the person first: I can show whether they have an account, signed in, or were sent an invite.",
      "If they have no account or never got the email, open Invites, create a one-click invite for their course, and send it to them yourself.",
      "Resending the sign-in email itself is not something I or the admin can do from a screen. Their own sign-in page sends a fresh code.",
    ],
    href: "/dashboard/admin/invites",
    linkLabel: "Go to Invites",
  },
  {
    id: "remove-from-course",
    title: "Remove someone from a course",
    keywords: ["remove", "unenroll", "un-enroll", "kick", "drop", "take off the roster", "delete learner", "remove from cohort"],
    steps: [
      "There is no screen that removes a person from one course. I did not find a remove or un-enroll button on the People tab.",
      "Ask Fonz to do it, and say the course and the people. Hiding a course is the only reversible option on screen.",
    ],
    href: "",
    linkLabel: "",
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
    keywords: ["location", "map", "state", "where are", "zip", "participant locations"],
    steps: ["Open Locations.", "Learner counts are grouped by state, from the ZIP codes people gave us.", "For a city breakdown by course or age, ask me."],
    href: "/dashboard/admin/locations",
    linkLabel: "Go to Locations",
  },
  {
    id: "survey-results",
    title: "Read survey results",
    keywords: ["survey", "feedback", "responses", "exit survey", "what learners say", "pre survey", "post survey", "pre-survey", "pulse", "where do results", "can't see results", "cannot see results", "where are the results"],
    steps: [
      "Open the Surveys tab for every survey in your program, or open a course and scroll to its Surveys section.",
      "Each survey opens to its report: summary and the answers. The report only lists a survey once someone has answered it, or when it is assigned to that course.",
      "If you cannot see results, check the course first (results sit under the course the learners are enrolled in) and that you are on the right program.",
    ],
    href: "/dashboard/admin?tab=insights",
    linkLabel: "Go to Surveys",
  },
  {
    id: "create-survey",
    title: "Create or edit a survey",
    keywords: ["create survey", "new survey", "add survey", "edit survey", "change survey", "add a question", "survey question", "reword", "post-session pulse", "swap the survey", "bring back survey"],
    steps: [
      "There is no admin screen to build or edit a survey. Surveys are set up by the dev team.",
      "Ask Fonz and send the course, the questions and who should get it. Public survey pages are not editable here either.",
    ],
    href: "",
    linkLabel: "",
  },
  {
    id: "attendance",
    title: "See who attended",
    keywords: ["attendance", "attended", "who came", "check in", "check-in", "showed up", "no show"],
    steps: [
      "Open the Attendance tab for all courses, or open a course and choose Attendance in its Students section.",
      "For a list with homework next to it, ask me for who attended.",
    ],
    href: "/dashboard/admin?tab=attendance",
    linkLabel: "Go to Attendance",
  },
  {
    id: "progress",
    title: "Check progress and engagement",
    keywords: ["progress", "engagement", "last active", "completion", "who logged in", "last login", "link clicks", "real time", "real-time"],
    steps: [
      "Open Progress for completion by course, or Engagement for activity over time.",
      "Engagement is rolled up once a day, so today's activity shows tomorrow. For a per-person list with last active, ask me.",
    ],
    href: "/dashboard/admin?tab=course-progress",
    linkLabel: "Go to Progress",
  },
  {
    id: "certificates",
    title: "Issue or find certificates",
    keywords: ["certificate", "certificates", "issue certificate", "bulk issue", "certificate correction", "old certificate", "auto issue", "completion"],
    steps: [
      "Open the course, find the Students section, and choose Certificates in the menu.",
      "Each person shows whether they are eligible. Issue one by one, or issue everyone eligible at once, and send the emails from the same panel.",
      "Auto-certificate courses issue at completion and the nightly job files any that were missed. To correct a name or a wrong logo, there is no edit screen: ask Fonz.",
    ],
    href: COURSES,
    linkLabel: "Go to Courses",
  },
  {
    id: "events",
    title: "Create or check an event",
    keywords: ["event", "events", "register", "registrations", "event page", "check in event", "event sign-up", "waitlist", "directory"],
    steps: [
      "Open Events to see every event with its status, or choose New event.",
      "Open an event to edit it, see registrations, import people, print the QR code, check people in, or read its survey.",
      "Ask me for event headcounts if you only need the numbers.",
    ],
    href: "/dashboard/admin/events",
    linkLabel: "Go to Events",
  },
  {
    id: "landing-pages",
    title: "Edit a landing or sign-up page",
    keywords: ["landing page", "sign-up page", "signup page", "page copy", "page photos", "referral code", "restrict sign-up", "landing"],
    steps: [
      "Open Landing pages and pick the page, or create a new one.",
      "Edit the text, photos, dates and sign-up questions, then publish.",
      "Limiting sign-up to people with a code is not something the page editor does. Use the invite list instead.",
    ],
    href: "/dashboard/admin/landing",
    linkLabel: "Go to Landing pages",
  },
  {
    id: "signups",
    title: "See who signed up for a course",
    keywords: ["signups", "sign-ups", "who signed up", "registered", "sign up list", "how many signed up", "pending"],
    steps: [
      "Open Signups. It lists everyone who registered by landing page, invite, Eventbrite or the invite list, with where they are: waiting, signed in, or on the roster.",
      "For counts across courses, ask me.",
    ],
    href: "/dashboard/admin/landing-signups",
    linkLabel: "Go to Signups",
  },
  {
    id: "reminders",
    title: "Reminder and confirmation emails",
    keywords: ["reminder", "reminders", "confirmation", "email cadence", "reminder wording", "when are reminders", "reminder schedule"],
    steps: [
      "Landing-page signups get reminders 1 week, 3 days, 24 hours and 1 hour before the session. Someone who signs up after a point never gets the earlier ones.",
      "Event registrations get a confirmation and one reminder.",
      "The wording is fixed in the platform and there is no screen to edit it. Ask Fonz to change it. Ask me about one person to see which reminders they got.",
    ],
    href: "",
    linkLabel: "",
  },
  {
    id: "live-session",
    title: "Live sessions, Zoom and guest logins",
    keywords: ["zoom", "breakout", "breakout rooms", "live session", "join link", "start the meeting", "start the call", "guest login", "instructor login", "external guest"],
    steps: [
      "Learners join a live session from the course week page. The join opens on the session's day and closes 30 minutes after it ends.",
      "Breakout rooms and starting the meeting are done in Zoom itself, not from the admin. There is no screen here to pre-assign breakout rooms.",
      "Instructors and guests sign in like any other account. I did not find a screen that hands out instructor or guest logins, so ask Fonz for those.",
    ],
    href: COURSES,
    linkLabel: "Go to Courses",
  },
  {
    id: "staff",
    title: "Add an instructor or give someone admin access",
    keywords: ["instructor", "teaching assistant", "ta ", "add admin", "give access", "admin access", "second program", "staff list"],
    steps: [
      "Super admins can open Access to give someone a second program, and Staff list to mark BGC or BCC employees so they stay out of learner numbers.",
      "I did not find a screen that assigns an instructor to a course or sets someone's role. Ask Fonz for those.",
    ],
    href: "/dashboard/admin/access",
    linkLabel: "Go to Access",
  },
  {
    id: "reports",
    title: "Impact numbers for funders and reports",
    keywords: ["funder", "report", "impact", "mvp", "board", "outcomes", "reporting", "nba", "truist", "totals"],
    steps: [
      "Open the MVP Dashboard for program-level totals and the reporting period.",
      "For counts by course, city or age, or exports, ask me. I do not have a per-funder view: funders are not a field on the platform.",
    ],
    href: "/dashboard/admin/mvp",
    linkLabel: "Go to MVP Dashboard",
  },
  {
    id: "platform-health",
    title: "Check platform health",
    keywords: ["health", "broken", "sentinel", "audit", "problem", "wonky", "not working"],
    steps: ["Open Platform health.", "Each check shows pass or fail, with a one-click fix where one exists."],
    href: "/dashboard/admin/health",
    linkLabel: "Go to Platform health",
  },
  {
    id: "walkthrough",
    title: "What can I do in the LXP?",
    keywords: ["walkthrough", "what can", "features", "overview", "tour", "is x in the lxp", "can we run a poll", "poll", "ama"],
    steps: [
      "Courses: build and run courses, sessions, attendance, certificates. People: roster and invites. Surveys and Engagement: results. Events and Landing pages: public sign-up.",
      "Ask me for numbers, lists and where things are. I cannot change anything yet.",
      "A live poll tool does not exist. Surveys can collect questions ahead of a session, but the dev team sets them up.",
    ],
    href: COURSES,
    linkLabel: "Go to Courses",
  },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9' -]+/g, " ");

export function matchHowTos(topic: string): HowTo[] {
  const t = ` ${norm(topic)} `;
  const scored = HOWTOS.map((h) => ({
    h,
    // A longer phrase is a more specific hit than a single word.
    score: h.keywords.filter((k) => t.includes(norm(k))).reduce((n, k) => n + norm(k).trim().split(" ").length, 0) + (t.includes(h.title.toLowerCase()) ? 2 : 0),
  }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, 2).map((x) => x.h);
}
