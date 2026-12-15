import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/server";

/** A multiple-choice question on a page's native signup form. */
/** `hint` renders as an info icon beside the question. An option named "Other" asks for text. */
export type SignupQuestion = { id: string; label: string; options: string[]; hint?: string };
export type ScheduleDay = { label: string; title: string };

export type LandingPartner =
  | { kind: "image"; src: string; alt: string; height?: number }
  | { kind: "wordmark"; label: string; height?: number };

/** A detailed-content block rendered below the hero (overview, what you'll
 *  learn, etc.). At most one section per page should set `emphasis`: it
 *  renders on the program's dark ground and acts as the spine of a long page.
 *  Two of them makes stripes. `beforeSignup` lifts a section above the signup
 *  form (desktop; a phone keeps the form last). */
export type LandingSection = { heading: string; body: string; emphasis?: boolean; beforeSignup?: boolean };

/** The person leading the course, shown as a headshot + bio block. */
export type LandingInstructor = {
  name: string;
  role?: string | null;
  bio: string;
  photoUrl?: string | null;
};

/** A selectable session/cohort date for native enrollment. */
export type LandingSession = {
  id: string;
  label: string;
  startUtc?: string | null;
  endUtc?: string | null;
  timezone?: string | null;
  /** The course this session enrolls into, when it differs from the page's
   *  own trackSlug (e.g. one run of a repeating course per date). Unset means
   *  the page's trackSlug. */
  trackSlug?: string | null;
};

/** The URL segment a landing page with no program is served under — the
 *  platform brand, Beyond Code Collective. */
export const PLATFORM_LANDING_PREFIX = "bcc";

/**
 * The brand segment a page's URL wears. A page that belongs to a program is
 * served under that program's slug (/bgc/<slug>); a page with no program is a
 * platform page and stays at /bcc/<slug>. Requesting the other prefix redirects
 * here, so a URL already on a flyer keeps working.
 */
export function landingPrefix(page: { programSlug: string | null }): string {
  return page.programSlug ?? PLATFORM_LANDING_PREFIX;
}

/** Canonical path for a page. */
export function landingPath(page: {
  programSlug: string | null;
  slug: string;
}): string {
  return `/${landingPrefix(page)}/${page.slug}`;
}

/** Slug out of an embedded `programs(slug)` join.
 *
 *  PostgREST returns a to-one embed as an object, but the client types it as an
 *  array. Reading only one shape would silently drop every page back onto
 *  /bcc/ if the other came back, so accept both. */
export function embeddedProgramSlug(v: unknown): string | null {
  const row = Array.isArray(v) ? v[0] : v;
  const slug = (row as { slug?: unknown } | null | undefined)?.slug;
  return typeof slug === "string" && slug ? slug : null;
}

export type LandingPage = {
  id: string;
  slug: string;
  /** Owning program's slug, or null for a platform page. Drives the URL. */
  programSlug: string | null;
  headerLabel: string;
  eyebrow: string | null;
  headline: string;
  subhead: string | null;
  accent: string;
  formLabel: string | null;
  trackSlug: string | null;
  /** Eventbrite event embedded on this page. NULL = use the email-magic-link form. */
  eventbriteEventId: string | null;
  /** Inline embed height override in px. NULL = component default (520). */
  embedHeight: number | null;
  schedule: ScheduleDay[];
  secondaryCtaLabel: string | null;
  secondaryCtaUrl: string | null;
  partners: LandingPartner[];
  heroImageUrl: string | null;
  /** 'cover' fills+crops (photos); 'contain' fits the whole image (posters). */
  heroFit: "cover" | "contain";
  /** Letterbox background behind a 'contain' hero. */
  heroBg: string | null;
  /** 'split' = edge-to-edge image panel; 'framed' = centered page, framed picture. */
  heroLayout: "split" | "framed";
  /** "dark" flips the page onto logo black; null/anything else = light. */
  pageTheme: string | null;
  footerText: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  bodySections: LandingSection[];
  instructor: LandingInstructor | null;
  sessions: LandingSession[];
  /** When true, render the native pick-a-date + enroll form (no Eventbrite). */
  nativeEnroll: boolean;
  /** Extra required questions asked on that form. */
  signupQuestions: SignupQuestion[];
  /** No date yet: the form only collects interest — no enrollment, no login link. */
  comingSoon: boolean;
  /** Leave the age-range and ZIP questions off the signup form. */
  hideAgeZip: boolean;
  /** Enroll an existing account at signup rather than when the emailed link is opened. */
  enrollOnSignup: boolean;
  enrollCtaLabel: string | null;
  /** Legacy single event link; superseded by landing_page_events, read only as a fallback. */
  eventSlug: string | null;
  /** Application-based programs: primary CTA links here instead of a form. */
  applyUrl: string | null;
  applyCtaLabel: string | null;
  /** Social/OG card image; falls back to the hero image. */
  ogImage: string | null;
  /** Logo overlaid top-right of the hero (e.g. a white sponsor logo). */
  sponsorLogoUrl: string | null;
  /** The program's own logo, shown above the headline. */
  logoUrl: string | null;
};

/** A session with no end time is treated as running this long past its start. */
const SESSION_FALLBACK_MS = 24 * 3_600_000;

/** True when the page has dated sessions and every one has finished. Pages
 *  with no sessions, or sessions without dates, never expire: there's no date
 *  to judge them by. */
export function landingHasExpired(
  sessions: LandingSession[],
  now: number = Date.now(),
): boolean {
  const ends = sessions
    .map((s) => {
      const end = s.endUtc ? Date.parse(s.endUtc) : NaN;
      if (!Number.isNaN(end)) return end;
      const start = s.startUtc ? Date.parse(s.startUtc) : NaN;
      return Number.isNaN(start) ? NaN : start + SESSION_FALLBACK_MS;
    })
    .filter((t) => !Number.isNaN(t));
  return ends.length > 0 && ends.every((t) => t < now);
}

/** Loads a published marketing landing page by slug (the /bcc/[slug] template
 *  reads this). Returns null if the slug doesn't exist, isn't published, or
 *  every dated session has already passed. */
export const getLandingPage = cache(async function getLandingPage(
  slug: string,
): Promise<LandingPage | null> {
  const svc = createServiceClient();
  const { data } = await svc
    .from("landing_pages")
    // The owning program comes back on the same round-trip; its slug is the
    // page's URL brand segment.
    .select("*, programs(slug)")
    .eq("slug", slug)
    .eq("published", true)
    .is("archived_at", null)
    .maybeSingle();
  if (!data) return null;
  if (landingHasExpired((data.sessions as LandingSession[] | null) ?? [])) return null;

  return {
    id: data.id as string,
    slug: data.slug as string,
    programSlug: embeddedProgramSlug(data.programs),
    headerLabel: (data.header_label as string) ?? "BCC Academy",
    eyebrow: (data.eyebrow as string | null) ?? null,
    headline: data.headline as string,
    subhead: (data.subhead as string | null) ?? null,
    accent: (data.accent as string) ?? "#1a1a1a",
    formLabel: (data.form_label as string | null) ?? null,
    trackSlug: (data.track_slug as string | null) ?? null,
    eventbriteEventId: (data.eventbrite_event_id as string | null) ?? null,
    embedHeight: (data.embed_height as number | null) ?? null,
    schedule: (data.schedule as ScheduleDay[] | null) ?? [],
    secondaryCtaLabel: (data.secondary_cta_label as string | null) ?? null,
    secondaryCtaUrl: (data.secondary_cta_url as string | null) ?? null,
    partners: (data.partners as LandingPartner[] | null) ?? [],
    heroImageUrl: (data.hero_image_url as string | null) ?? null,
    heroFit: (data.hero_fit as string | null) === "contain" ? "contain" : "cover",
    heroBg: (data.hero_bg as string | null) ?? null,
    heroLayout: (data.hero_layout as string | null) === "framed" ? "framed" : "split",
    pageTheme: (data.page_theme as string | null) ?? null,
    footerText: (data.footer_text as string | null) ?? null,
    metaTitle: (data.meta_title as string | null) ?? null,
    metaDescription: (data.meta_description as string | null) ?? null,
    bodySections: (data.body_sections as LandingSection[] | null) ?? [],
    instructor: (data.instructor as LandingInstructor | null) ?? null,
    sessions: (data.sessions as LandingSession[] | null) ?? [],
    nativeEnroll: (data.native_enroll as boolean | null) ?? false,
    signupQuestions: (data.signup_questions as SignupQuestion[] | null) ?? [],
    comingSoon: (data.coming_soon as boolean | null) ?? false,
    hideAgeZip: (data.hide_age_zip as boolean | null) ?? false,
    enrollOnSignup: (data.enroll_on_signup as boolean | null) ?? false,
    enrollCtaLabel: (data.enroll_cta_label as string | null) ?? null,
    eventSlug: (data.event_slug as string | null) ?? null,
    applyUrl: (data.apply_url as string | null) ?? null,
    applyCtaLabel: (data.apply_cta_label as string | null) ?? null,
    ogImage: (data.og_image as string | null) ?? null,
    sponsorLogoUrl: (data.sponsor_logo_url as string | null) ?? null,
    logoUrl: (data.logo_url as string | null) ?? null,
  };
});

/** The hero image + accent from the landing page that feeds a track, so the
 *  in-portal holding page can echo the page the learner just registered on.
 *  Returns null if no published landing page points at this track. */
export async function getLandingHeroForTrack(
  trackSlug: string,
): Promise<{ heroImageUrl: string | null; accent: string } | null> {
  const svc = createServiceClient();
  const { data } = await svc
    .from("landing_pages")
    .select("hero_image_url, accent")
    .eq("track_slug", trackSlug)
    .eq("published", true)
    .is("archived_at", null)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  return {
    heroImageUrl: (data.hero_image_url as string | null) ?? null,
    accent: (data.accent as string | null) ?? "#1D59FF",
  };
}

/** Reverse lookup: which published landing page embeds this Eventbrite event.
 *  The order.placed webhook only knows the event id, so this maps it back to the
 *  page's track. Returns the slug + track, or null if no page is wired to it. */
export async function getLandingByEventbriteId(
  eventbriteEventId: string,
): Promise<{ slug: string; trackSlug: string | null } | null> {
  const svc = createServiceClient();
  const { data } = await svc
    .from("landing_pages")
    .select("slug, track_slug")
    .eq("eventbrite_event_id", eventbriteEventId)
    .eq("published", true)
    .is("archived_at", null)
    .maybeSingle();
  if (!data) return null;
  return {
    slug: data.slug as string,
    trackSlug: (data.track_slug as string | null) ?? null,
  };
}

/**
 * Mirror of ensureCourseForLanding: give a freshly created course a landing
 * page at the same slug, so /bcc/<slug> exists to send people to.
 *
 * Created UNPUBLISHED, with no owning program — the admin picks the program
 * (which sets the URL brand segment) when they fill the page in. The copy is a
 * placeholder derived from the course name, and a live page carrying "Sign up
 * for X" with nothing else on it is worse than no page.
 *
 * Idempotent, and never steals a slug: if anything already occupies it, or a
 * page already points at this course, it leaves both alone.
 */
export async function ensureLandingForCourse(
  svc: ReturnType<typeof createServiceClient>,
  trackSlug: string,
  courseName: string,
  programSlug: string,
  /** Drafted copy from the course importer/generator, already reviewed by the
   *  admin. Absent for the manual builder, which keeps the bare stub. */
  content?: {
    headline?: string;
    subhead?: string;
    eyebrow?: string;
    bodySections?: LandingSection[];
    schedule?: ScheduleDay[];
    /** Cohort start date(s) the signup form lets people pick. Non-empty turns
     *  on native enrollment. */
    sessions?: LandingSession[];
  },
): Promise<{ created: boolean; slug: string | null }> {
  const { data: bySlug } = await svc
    .from("landing_pages")
    .select("slug")
    .eq("slug", trackSlug)
    .maybeSingle<{ slug: string }>();
  if (bySlug) return { created: false, slug: bySlug.slug };

  const { data: byTrack } = await svc
    .from("landing_pages")
    .select("slug")
    .eq("track_slug", trackSlug)
    .maybeSingle<{ slug: string }>();
  if (byTrack) return { created: false, slug: byTrack.slug };

  // The page is the course's, so it lives in the course's program. Without
  // this it was a platform (/bcc/) page, which a program admin can't see or
  // edit: the "Write the landing page" link after creating a course 404'd.
  const { data: programRow } = await svc
    .from("programs")
    .select("id")
    .eq("slug", programSlug)
    .maybeSingle<{ id: string }>();

  const { error } = await svc.from("landing_pages").insert({
    slug: trackSlug,
    program_id: programRow?.id ?? null,
    published: false,
    header_label: "BCC Academy",
    headline: content?.headline?.trim() || courseName,
    subhead: content?.subhead?.trim() || null,
    eyebrow: content?.eyebrow?.trim() || null,
    track_slug: trackSlug,
    accent: "#1a1a1a",
    // With a cohort date the page offers the real signup form (name, email,
    // ZIP, date) rather than the bare email box — an email alone can't tell
    // us who enrolled or where they are. Without a date native_enroll must
    // stay off: the form can't render a date picker with nothing to pick.
    native_enroll: (content?.sessions?.length ?? 0) > 0,
    schedule: content?.schedule ?? [],
    partners: [],
    sessions: content?.sessions ?? [],
    body_sections: content?.bodySections ?? [],
    updated_at: new Date().toISOString(),
  });

  if (error) {
    // Never fail the course on this. The course is real and already saved; the
    // admin can add a landing page by hand from Manage Landing Pages.
    console.error(`[ensureLandingForCourse] insert failed for ${programSlug}/${trackSlug}:`, error);
    return { created: false, slug: null };
  }
  return { created: true, slug: trackSlug };
}
