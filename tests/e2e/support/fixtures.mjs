// Fake fixtures for the Supabase stub. All data invented; example.test emails.
const iso = (d) => d.toISOString().slice(0, 10);
const today = new Date();
const addDays = (n) => new Date(today.getTime() + n * 86400000);

export const PROGRAM_ID = "00000000-0000-4000-8000-000000000001";
export const LIB_SERIES_ID = "30000000-0000-4000-8000-000000000001";
export const LIB_VIDEO_IDS = ["30000000-0000-4000-8000-0000000000a1", "30000000-0000-4000-8000-0000000000a2"];
// Hidden test series for Code Along steps: one video, three steps, a dummy zip. Fixture only, never prod data.
export const CA_SERIES_ID = "30000000-0000-4000-8000-000000000002";
export const CA_VIDEO_ID = "30000000-0000-4000-8000-0000000000b1";
export const CA_STEP_IDS = ["30000000-0000-4000-8000-0000000000c1", "30000000-0000-4000-8000-0000000000c2", "30000000-0000-4000-8000-0000000000c3"];
// Episode two has one step and an empty checklist, the shape of prod's last Code Along episode.
export const CA_VIDEO_TWO_ID = "30000000-0000-4000-8000-0000000000b2";
export const CA_STEP_TWO_ID = "30000000-0000-4000-8000-0000000000c4";
export const COHORT_ID = "00000000-0000-4000-8000-0000000000c1";

const cohort = {
  id: COHORT_ID, name: "e2e-cohort", display_name: "E2E Cohort",
  start_date: iso(addDays(-14)), end_date: iso(addDays(60)), total_weeks: 8, created_at: "2026-01-01T00:00:00Z",
};

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
// Fake HS256-shaped JWT (not signed). The stub recognises it by exact string;
// supabase-js falls back to GET /auth/v1/user for HS* tokens.
export const fakeJwt = (id, email) =>
  `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: id, email, role: "authenticated", aud: "authenticated", exp: 4102444800 })}.e2e`;

const RAW_USERS = [
  { key: "student", id: "10000000-0000-4000-8000-000000000001", email: "student@example.test", token: "e2e-token-student", role: "student", first: "Sam", last: "Student", tracks: ["mass"] },
  { key: "future", id: "10000000-0000-4000-8000-000000000006", email: "future@example.test", role: "student", first: "Fay", last: "Future", tracks: ["techplus"] },
  { key: "empty", id: "10000000-0000-4000-8000-000000000002", email: "empty@example.test", token: "e2e-token-empty", role: "student", first: "Erin", last: "Empty", tracks: [] },
  { key: "instructor", id: "10000000-0000-4000-8000-000000000003", email: "instructor@example.test", token: "e2e-token-instructor", role: "instructor", first: "Ivy", last: "Instructor", tracks: [], teaches: ["mass"] },
  { key: "admin", id: "10000000-0000-4000-8000-000000000004", email: "admin@example.test", token: "e2e-token-admin", role: "admin", first: "Ada", last: "Admin", tracks: [] },
  { key: "super", id: "10000000-0000-4000-8000-000000000005", email: "super@example.test", token: "e2e-token-super", role: "super_admin", first: "Sue", last: "Super", tracks: [] },
];

export const USERS = RAW_USERS.map((u) => ({ ...u, token: fakeJwt(u.id, u.email) }));

/** `expired: true` gives a session whose access token has lapsed, with a fresh single-use refresh token. */
export function sessionCookie(u, { expired = false } = {}) {
  const sess = { access_token: u.token, refresh_token: expired ? `rt-${u.key}-1` : "r", expires_at: expired ? Math.floor(Date.now() / 1000) - 600 : 4102444800, expires_in: 86400, token_type: "bearer", user: { id: u.id, email: u.email, aud: "authenticated" } };
  return { name: "sb-localhost-auth-token", value: "base64-" + Buffer.from(JSON.stringify(sess)).toString("base64url") };
}

export function FIXTURES(/* caller */) {
  const students = USERS.map((u) => ({
    id: u.id, email: u.email, first_name: u.first, last_name: u.last, avatar_url: null, role: u.role,
    is_staff: false, is_test: false, cohort_id: COHORT_ID, program_id: PROGRAM_ID, onboarding_completed: true,
    welcome_seen_at: "2026-01-02T00:00:00Z", cohorts: cohort, zip: "30301", date_of_birth: "2000-01-01",
  }));
  return {
    programs: [{ id: PROGRAM_ID, slug: "atg", name: "Beyond the Game", is_dynamic: false, org: "bcc" }, { id: "00000000-0000-4000-8000-000000000002", slug: "catalyst", name: "Catalyst", is_dynamic: false, org: "bcc" }, { id: "00000000-0000-4000-8000-000000000003", slug: "bgc", name: "Black Girls Code", is_dynamic: false, org: "bgc" }],
    cohorts: [cohort],
    students,
    track_completions: [{ certificate_id: "00000000-0000-4000-8000-000000000999", student_id: USERS[0].id, track_slug: "mass", program_id: PROGRAM_ID, completed_at: "2026-03-01T17:00:00Z", students: { first_name: USERS[0].first, last_name: USERS[0].last }, programs: { slug: "atg", name: "Beyond the Game" } }],
    student_tracks: USERS.flatMap((u) => u.tracks.map((t) => ({ student_id: u.id, track_slug: t, program_id: PROGRAM_ID, enrolled_at: "2026-01-03T00:00:00Z", status: "active" }))),
    instructor_tracks: USERS.flatMap((u) => (u.teaches || []).map((t) => ({ student_id: u.id, track_slug: t, program_id: PROGRAM_ID }))),
    track_overrides: [{ track_slug: "techplus", program_id: PROGRAM_ID, programs: { slug: "atg" }, start_date: iso(addDays(30)), total_weeks: 6 }],
    allowed_signup_emails: [{ email: "invited@example.test", track_slug: "mass" }],
    applications: [{
      id: "20000000-0000-4000-8000-000000000001", slug: "e2e-open-app", program_id: PROGRAM_ID, track_slug: null,
      title: "E2E Open Application", description: "Fixture application used by local E2E.",
      questions: [
        { type: "text", id: "why", label: "Why do you want to join?", required: true },
      ],
      hidden_questions: [], open: true, closes_at: null, notify_email: null, created_at: "2026-01-01T00:00:00Z",
    }],
    landing_pages: [{
      slug: "e2e-landing", published: true, program_id: PROGRAM_ID, programs: { slug: "atg" }, header_label: "BCC Academy",
      eyebrow: "E2E", headline: "E2E Landing Headline", subhead: "Fixture landing page.", accent: "#1D59FF",
      schedule: [], partners: [], body_sections: [], sessions: [], signup_questions: [], native_enroll: false,
      coming_soon: false, hide_age_zip: false, enroll_on_signup: false,
    }, {
      // Platform-level page (no program), used by the BCC landing spec.
      slug: "e2e-platform-landing", published: true, program_id: null, programs: null, header_label: "Catalyst Labs",
      eyebrow: "Ready to build?", headline: "Build your first project\nin 90 minutes", subhead: "No tech background needed.", accent: "#1D59FF",
      schedule: [{ label: "Jan 12", title: "Live session" }], partners: [],
      body_sections: [{ heading: "What you will learn", body: "How AI works in plain English." }, { heading: "Free and live", body: "Join from anywhere.", emphasis: true }],
      sessions: [], signup_questions: [], native_enroll: false, coming_soon: false, hide_age_zip: false, enroll_on_signup: false,
    }, {
      // BGC-owned page, used by the BGC landing spec.
      slug: "e2e-bgc-landing", published: true, program_id: "00000000-0000-4000-8000-000000000003", programs: { slug: "bgc" }, header_label: "Black Girls Code",
      eyebrow: "Workshop", headline: "Build your first project\nin 90 minutes", subhead: "No tech background needed.", accent: "#6D2DD9",
      schedule: [], partners: [], body_sections: [{ heading: "What you will learn", body: "How AI works in plain English." }],
      sessions: [], signup_questions: [], native_enroll: false, coming_soon: false, hide_age_zip: false, enroll_on_signup: false,
    }],
    events: [
      { id: "50000000-0000-4000-8000-000000000001", program_id: PROGRAM_ID, slug: "e2e-ai-basics", title: "AI basics live", description: "A live session.", starts_at: new Date(addDays(3).setUTCHours(22,0,0,0)).toISOString(), ends_at: null, timezone: "America/New_York", location: "Online", join_url: null, capacity: null, max_attendees_per_registration: 1, status: "open", waitlist_enabled: false, show_remaining_seats: false, hidden_questions: [], offer_window_hours: 24, cover_image_url: null, organizer_name: null, format: "virtual", categories: [], age_min: null, age_max: null, archived_at: null },
      { id: "50000000-0000-4000-8000-000000000002", program_id: PROGRAM_ID, slug: "e2e-resume-lab", title: "Resume lab", description: "A live session.", starts_at: new Date(addDays(6).setUTCHours(23,0,0,0)).toISOString(), ends_at: null, timezone: "America/New_York", location: "Online", join_url: null, capacity: null, max_attendees_per_registration: 1, status: "open", waitlist_enabled: false, show_remaining_seats: false, hidden_questions: [], offer_window_hours: 24, cover_image_url: null, organizer_name: null, format: "virtual", categories: [], age_min: null, age_max: null, archived_at: null },
    ],
    event_registrations: [{ event_id: "50000000-0000-4000-8000-000000000001", parent_email: "student@example.test", status: "confirmed" }],
    session_content: [],
    library_series: [{ id: LIB_SERIES_ID, slug: "e2e-series", category: "E2E", platform: "Test", title: "E2E series", description: null, position: 1, hidden: false }, { id: CA_SERIES_ID, slug: "code-along-test", category: "E2E", platform: "Test", title: "Code Along test series", description: null, position: 2, hidden: false }, { id: "30000000-0000-4000-8000-000000000003", slug: "hidden-test", category: "E2E", platform: "Test", title: "Hidden test series", description: null, position: 3, hidden: true }],
    library_videos: [
      { id: "40000000-0000-4000-8000-0000000000a1", series_id: "30000000-0000-4000-8000-000000000003", provider: "youtube", source: "eeeeeeeeeee", slug: "hidden-one", title: "Hidden episode", channel_name: null, thumbnail_url: null, description: null, resources: [], position: 1 },
      { id: CA_VIDEO_ID, series_id: CA_SERIES_ID, provider: "youtube", source: "ccccccccccc", slug: "episode-one", title: "Code Along episode one", channel_name: null, thumbnail_url: null, description: null, resources: [], position: 1 },
      { id: CA_VIDEO_TWO_ID, series_id: CA_SERIES_ID, provider: "youtube", source: "ddddddddddd", slug: "episode-two", title: "Code Along episode two", channel_name: null, thumbnail_url: null, description: null, resources: [], position: 2 },
      { id: LIB_VIDEO_IDS[0], series_id: LIB_SERIES_ID, provider: "youtube", source: "aaaaaaaaaaa", slug: "aaaaaaaaaaa", title: "E2E video one", channel_name: "Chan", thumbnail_url: null, description: null, resources: [], position: 1 },
      { id: LIB_VIDEO_IDS[1], series_id: LIB_SERIES_ID, provider: "youtube", source: "bbbbbbbbbbb", slug: "bbbbbbbbbbb", title: "E2E video two", channel_name: "Chan", thumbnail_url: null, description: null, resources: [], position: 2 },
    ],
    library_progress: [],
    library_steps: [
      { id: CA_STEP_IDS[0], video_id: CA_VIDEO_ID, position: 1, title: "Create the project", body: "Open Xcode and make a new `App` project.", start_seconds: 0, checklist: ["Xcode is open", "Project is named MusicApp"], code_url: "https://example.test/code-along/step-1.zip" },
      { id: CA_STEP_IDS[1], video_id: CA_VIDEO_ID, position: 2, title: "Add a song row", body: "Build one row with a title and an artist.", start_seconds: 95, checklist: ["SongRow compiles", "Preview shows a row"], code_url: "https://example.test/code-along/step-2.zip" },
      { id: CA_STEP_IDS[2], video_id: CA_VIDEO_ID, position: 3, title: "Show the list", body: "Put rows in a `List`.", start_seconds: 210, checklist: ["The list scrolls"], code_url: "https://example.test/code-along/step-3.zip" },
      { id: CA_STEP_TWO_ID, video_id: CA_VIDEO_TWO_ID, position: 1, title: "Watch", body: null, start_seconds: 0, checklist: [], code_url: null },
    ],
  };
}
