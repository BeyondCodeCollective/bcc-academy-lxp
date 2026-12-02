"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveLandingPageAction, uploadLandingImageAction, listLibraryPhotosAction } from "./actions";
import type { LandingPageInput, LibraryPickerPhoto } from "./actions";
import type { ScheduleDay, LandingPartner, LandingSession, LandingSection } from "@/lib/landing-pages";
import { CaretDown } from "@phosphor-icons/react";
import { Field, fieldInput, buttonClass } from "@/components/ui";
import { toSlug } from "@/lib/programs/slug";
import { compressImage } from "@/lib/compress-image";

/** Partner row in form state — both kinds carry every field so toggling kind
 *  doesn't lose what the user already typed. */
type PartnerDraft = {
  kind: "image" | "wordmark";
  src: string;
  alt: string;
  label: string;
  height: string;
};

const emptyPartner = (): PartnerDraft => ({ kind: "wordmark", src: "", alt: "", label: "", height: "" });

/** One collapsible block of the builder. Native details/summary keeps it
 *  keyboard- and screen-reader-friendly with no state to manage. */
function FormSection({
  title,
  count,
  defaultOpen = false,
  className = "",
  children,
}: {
  title: string;
  count?: number;
  defaultOpen?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <details open={defaultOpen} className="panel group/section">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-4 [&::-webkit-details-marker]:hidden">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {count !== undefined && count > 0 && (
          <span className="text-micro font-semibold text-ink-faint">{count}</span>
        )}
        <CaretDown
          size={16}
          aria-hidden
          className="ml-auto text-ink-faint transition-transform group-open/section:rotate-180"
        />
      </summary>
      <div className={`flex flex-col px-5 pb-5 ${className}`}>{children}</div>
    </details>
  );
}

/** BGC brand colors offered as one-click accents. The landing page flips
 *  button text to black on light accents and drops accent-colored text to ink
 *  where it would wash out, so the pale brand colors are safe to offer. The
 *  lilac and sky tints are left to Custom. */
const BRAND_ACCENTS = [
  { name: "Essential Orange", hex: "#FF9200" },
  { name: "Urgent Orange", hex: "#FF4B00" },
  { name: "Variable Peach", hex: "#FFB668" },
  { name: "Debug Yellow", hex: "#FFEF00" },
  { name: "Cache Teal", hex: "#00F0A5" },
  { name: "Breakpoint Pink", hex: "#FF0041" },
  { name: "Wildcard Magenta", hex: "#FF009C" },
  { name: "Cursor Black", hex: "#000000" },
];

export type LandingFormInitial = LandingPageInput;

function toDrafts(partners: LandingPartner[]): PartnerDraft[] {
  return partners.map((p) =>
    p.kind === "image"
      ? { kind: "image", src: p.src, alt: p.alt, label: "", height: p.height ? String(p.height) : "" }
      : { kind: "wordmark", src: "", alt: "", label: p.label, height: p.height ? String(p.height) : "" },
  );
}

export function LandingForm({
  initial,
  originalSlug,
  programs,
  allowPlatform = true,
  events = [],
}: {
  initial: LandingFormInitial;
  /** Events this admin can attach (slug, title, program). */
  events?: { slug: string; title: string; programSlug: string | null }[];
  /** Present when editing — lets the action delete the old row on a slug rename. */
  originalSlug?: string;
  /** Programs the actor may file the page under, for the owner picker that
   *  decides the page's URL. */
  programs: { slug: string; name: string }[];
  /** Offer "BCC Academy (platform)" (a page owned by no program, served at
   *  /bcc/). Off for program admins, whose pages are always their program's. */
  allowPlatform?: boolean;
}) {
  const router = useRouter();
  const isEdit = !!originalSlug;

  const [slug, setSlug] = useState(initial.slug);
  const [programSlug, setProgramSlug] = useState(initial.programSlug);
  const [published, setPublished] = useState(initial.published);
  const [headerLabel, setHeaderLabel] = useState(initial.headerLabel);
  const [eyebrow, setEyebrow] = useState(initial.eyebrow);
  const [headline, setHeadline] = useState(initial.headline);
  const [subhead, setSubhead] = useState(initial.subhead);
  const [accent, setAccent] = useState(initial.accent);
  const [formLabel, setFormLabel] = useState(initial.formLabel);
  const [trackSlug, setTrackSlug] = useState(initial.trackSlug);
  const [eventbriteEventId, setEventbriteEventId] = useState(initial.eventbriteEventId);
  const [embedHeight, setEmbedHeight] = useState(
    initial.embedHeight != null ? String(initial.embedHeight) : "",
  );
  const [schedule, setSchedule] = useState<ScheduleDay[]>(
    initial.schedule.length ? initial.schedule : [],
  );
  const [nativeEnroll, setNativeEnroll] = useState(initial.nativeEnroll);
  const [eventSlug, setEventSlug] = useState(initial.eventSlug ?? "");
  const [comingSoon, setComingSoon] = useState(initial.comingSoon);
  const [hideAgeZip, setHideAgeZip] = useState(initial.hideAgeZip);
  const [enrollOnSignup, setEnrollOnSignup] = useState(initial.enrollOnSignup);
  const [sessions, setSessions] = useState<LandingSession[]>(initial.sessions);
  const [enrollCtaLabel, setEnrollCtaLabel] = useState(initial.enrollCtaLabel);
  const [bodySections, setBodySections] = useState<LandingSection[]>(initial.bodySections);
  const [instructor, setInstructor] = useState(initial.instructor);
  const [uploadingInstructor, setUploadingInstructor] = useState(false);
  const [uploadingPartner, setUploadingPartner] = useState<number | null>(null);
  const [secondaryCtaLabel, setSecondaryCtaLabel] = useState(initial.secondaryCtaLabel);
  const [secondaryCtaUrl, setSecondaryCtaUrl] = useState(initial.secondaryCtaUrl);
  const [partners, setPartners] = useState<PartnerDraft[]>(toDrafts(initial.partners));
  const [heroImageUrl, setHeroImageUrl] = useState(initial.heroImageUrl);
  const [logoUrl, setLogoUrl] = useState(initial.logoUrl);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoUploadError, setLogoUploadError] = useState<string | null>(null);
  const [darkTheme, setDarkTheme] = useState(initial.pageTheme === "dark");
  const [uploadingHero, setUploadingHero] = useState(false);
  const [heroUploadError, setHeroUploadError] = useState<string | null>(null);
  // Library picker: photos load the first time the panel opens.
  // Which field's picker is open (one at a time); photos are shared across fields.
  const [libraryFor, setLibraryFor] = useState<string | null>(null);
  const [libraryPhotos, setLibraryPhotos] = useState<LibraryPickerPhoto[] | null>(null);
  const [libraryQuery, setLibraryQuery] = useState("");
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [footerText, setFooterText] = useState(initial.footerText);
  const [metaTitle, setMetaTitle] = useState(initial.metaTitle);
  const [metaDescription, setMetaDescription] = useState(initial.metaDescription);

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewSlug = toSlug(slug);
  const accentValid = /^#[0-9a-fA-F]{6}$/.test(accent.trim());
  // A saved off-brand color opens straight into Custom so it isn't hidden.
  const [customAccent, setCustomAccent] = useState(false);
  const isBrandAccent = BRAND_ACCENTS.some((c) => c.hex.toLowerCase() === accent.trim().toLowerCase());
  const showCustomAccent = customAccent || !isBrandAccent;

  function updateSchedule(i: number, patch: Partial<ScheduleDay>) {
    setSchedule((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  }
  function updatePartner(i: number, patch: Partial<PartnerDraft>) {
    setPartners((prev) => prev.map((p, idx) => (idx === i ? { ...p, ...patch } : p)));
  }
  function updateSession(i: number, patch: Partial<LandingSession>) {
    setSessions((prev) => prev.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));
  }
  function updateSection(i: number, patch: Partial<LandingSection>) {
    setBodySections((prev) => prev.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);

    const partnersOut: LandingPartner[] = partners
      .map((p): LandingPartner | null => {
        const height = p.height.trim() ? Number(p.height) : undefined;
        if (p.kind === "image") {
          if (!p.src.trim()) return null;
          return { kind: "image", src: p.src.trim(), alt: p.alt.trim(), ...(height ? { height } : {}) };
        }
        if (!p.label.trim()) return null;
        return { kind: "wordmark", label: p.label.trim(), ...(height ? { height } : {}) };
      })
      .filter((p): p is LandingPartner => p !== null);

    try {
      const res = await saveLandingPageAction(
        {
          slug,
          programSlug,
          published,
          headerLabel,
          eyebrow,
          headline,
          subhead,
          accent,
          formLabel,
          trackSlug,
          eventbriteEventId,
          embedHeight: embedHeight.trim() ? Number(embedHeight) : null,
          schedule,
          secondaryCtaLabel,
          secondaryCtaUrl,
          partners: partnersOut,
          heroImageUrl,
          logoUrl,
          pageTheme: darkTheme ? "dark" : "",
          footerText,
          metaTitle,
          metaDescription,
          nativeEnroll,
          eventSlug: eventSlug || null,
          comingSoon,
          hideAgeZip,
          enrollOnSignup,
          sessions,
          enrollCtaLabel,
          bodySections,
          instructor,
        },
        originalSlug,
      );

      if (res.success) {
        // A course was created for this page: send them straight to it so it
        // gets a name, instructor, and schedule instead of sitting unscheduled.
        router.push(
          res.courseCreated
            ? `/dashboard/admin/programs/${encodeURIComponent(res.courseSlug)}/edit?created=1&from=landing`
            : "/dashboard/admin/landing",
        );
        router.refresh();
      } else {
        setError(res.error);
        setPending(false);
      }
    } catch {
      setError("Something went wrong. Please try again.");
      setPending(false);
    }
  }

  async function toggleLibrary(key: string) {
    const open = libraryFor !== key;
    setLibraryFor(open ? key : null);
    if (!open || libraryPhotos) return;
    setLibraryError(null);
    try {
      setLibraryPhotos(await listLibraryPhotosAction());
    } catch {
      setLibraryError("Could not load the library. Please try again.");
    }
  }

  function libraryButton(key: string) {
    return (
      <button
        type="button"
        aria-expanded={libraryFor === key}
        className={`${buttonClass("secondary", "sm")} shrink-0`}
        onClick={() => toggleLibrary(key)}
      >
        Choose from library
      </button>
    );
  }

  function libraryPanel(key: string, onPick: (url: string) => void) {
    return (
      <>
        {libraryFor === key && (
      <div className="mt-3 space-y-3 rounded-lg border border-ink/10 p-3">
        <input
          type="search"
          aria-label="Search the library"
          placeholder="Search by description or tag"
          value={libraryQuery}
          onChange={(e) => setLibraryQuery(e.target.value)}
          className={fieldInput}
        />
        {libraryError ? (
          <p className="text-xs text-red-600">{libraryError}</p>
        ) : !libraryPhotos ? (
          <p className="text-xs text-ink-soft">Loading photos…</p>
        ) : (
          (() => {
            const q = libraryQuery.trim().toLowerCase();
            const shown = q
              ? libraryPhotos.filter((ph) =>
                  `${ph.description ?? ""} ${ph.tags.join(" ")}`.toLowerCase().includes(q),
                )
              : libraryPhotos;
            if (shown.length === 0) {
              return <p className="text-xs text-ink-soft">No photos match that search.</p>;
            }
            return (
              <div className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3 lg:grid-cols-4">
                {shown.map((ph) => (
                  <button
                    key={ph.id}
                    type="button"
                    title={ph.description ?? undefined}
                    aria-label={ph.description ?? "Library photo"}
                    onClick={() => {
                      onPick(ph.url);
                      setLibraryFor(null);
                    }}
                    className="overflow-hidden rounded-md border border-ink/10 bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
                  >
                    {/* Plain img: same reasoning as the Media page, a
                        grid of hundreds of admin-only thumbnails. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={ph.url}
                      alt=""
                      loading="lazy"
                      className="aspect-[4/3] w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            );
          })()
        )}
      </div>
    )}
      </>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      // Sections start collapsed; a required field in a closed one can't take
      // focus, so open its section when the browser flags it invalid.
      onInvalidCapture={(e) => {
        const section = (e.target as HTMLElement).closest("details");
        if (section) section.open = true;
      }}
      className="space-y-3"
    >
      {/* ── Basics ── */}
      <FormSection title="Basics" defaultOpen className="space-y-5">
        <Field
          label="Program"
          hint="whose campaign this is — it decides the URL"
        >
          <select
            value={programSlug}
            onChange={(e) => setProgramSlug(e.target.value)}
            className={fieldInput}
          >
            {allowPlatform && <option value="">BCC Academy (platform)</option>}
            {programs.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Slug" hint="the URL path">
          <input
            type="text"
            required
            placeholder="bgc-roblox"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            className={`${fieldInput} font-mono`}
          />
          {previewSlug && (
            <p className="mt-1.5 font-mono text-xs text-ink-soft">
              bccacademy.io/
              <span className="text-primary">{programSlug || "bcc"}</span>/
              <span className="text-primary">{previewSlug}</span>
            </p>
          )}
        </Field>

        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={darkTheme}
            onChange={(e) => setDarkTheme(e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
          <span className="text-sm text-ink">
            Dark page{" "}
            <span className="text-ink-faint">— black background, cream text</span>
          </span>
        </label>

        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={published}
            onChange={(e) => setPublished(e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
          <span className="text-sm text-ink">
            Published{" "}
            <span className="text-ink-faint">— when off, the page returns 404</span>
          </span>
        </label>

        <Field label="Header label" hint="small uppercase label, top-left">
          <input
            type="text"
            placeholder="BCC Academy"
            value={headerLabel}
            onChange={(e) => setHeaderLabel(e.target.value)}
            className={fieldInput}
          />
        </Field>
      </FormSection>

      {/* ── Hero copy ── */}
      <FormSection title="Hero" defaultOpen className="space-y-5">
        <Field label="Eyebrow" hint="optional small accent line above the headline">
          <input
            type="text"
            placeholder="Summer Camp · Ages 9–14"
            value={eyebrow}
            onChange={(e) => setEyebrow(e.target.value)}
            className={fieldInput}
          />
        </Field>

        <Field label="Headline" hint="each new line becomes a line break on the page">
          <textarea
            required
            rows={3}
            placeholder={"She won't just\nplay Roblox.\nShe'll build it."}
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
            className={`${fieldInput} resize-y`}
          />
        </Field>

        <Field
          label="Subhead"
          hint="optional — blank line = new paragraph, lines starting with - become bullets, **text** = bold"
        >
          <textarea
            rows={2}
            value={subhead}
            onChange={(e) => setSubhead(e.target.value)}
            className={`${fieldInput} resize-y`}
          />
        </Field>

        <Field label="Accent color" hint="buttons, links and highlights on the page">
          <div role="radiogroup" aria-label="Accent color" className="flex flex-wrap gap-2">
            {BRAND_ACCENTS.map((c) => {
              const selected = accent.trim().toLowerCase() === c.hex.toLowerCase();
              return (
                <button
                  key={c.hex}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    setAccent(c.hex);
                    setCustomAccent(false);
                  }}
                  className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm text-ink transition-colors ${
                    selected ? "border-ink bg-surface-soft" : "border-rule hover:border-ink-faint"
                  }`}
                >
                  <span className="h-4 w-4 rounded-full" style={{ backgroundColor: c.hex }} aria-hidden />
                  {c.name}
                </button>
              );
            })}
            <button
              type="button"
              role="radio"
              aria-checked={showCustomAccent}
              onClick={() => setCustomAccent(true)}
              className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm text-ink transition-colors ${
                showCustomAccent ? "border-ink bg-surface-soft" : "border-rule hover:border-ink-faint"
              }`}
            >
              <span
                className="h-4 w-4 rounded-full border border-rule"
                style={{ backgroundColor: showCustomAccent && accentValid ? accent.trim() : undefined }}
                aria-hidden
              />
              Custom
            </button>
          </div>
          {showCustomAccent && (
            <input
              type="text"
              aria-label="Custom accent hex"
              placeholder="#1D59FF"
              value={accent}
              onChange={(e) => setAccent(e.target.value)}
              className={`${fieldInput} mt-2 font-mono`}
            />
          )}
        </Field>
      </FormSection>

      {/* ── Sign-up form ── */}
      <FormSection title="Sign-up form" className="space-y-5">
        <Field label="Form label" hint="small label above the email field">
          <input
            type="text"
            placeholder="Get on the list"
            value={formLabel}
            onChange={(e) => setFormLabel(e.target.value)}
            className={fieldInput}
          />
        </Field>

        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={comingSoon}
            onChange={(e) => setComingSoon(e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
          <span className="text-sm text-ink">
            Coming soon{" "}
            <span className="text-ink-faint">
              — no date yet: the form collects name + email only and enrolls no one. Overrides the
              options below. Untick it once the cohort is scheduled.
            </span>
          </span>
        </label>

        <label className="block">
          <span className="text-sm text-ink">
            Event registration{" "}
            <span className="text-ink-faint">
              — host an event&apos;s sign-up here: one parent, up to five attendees, ticket per child, waitlist when
              full. Overrides the cohort form and Eventbrite below.
            </span>
          </span>
          <select
            value={eventSlug}
            onChange={(e) => setEventSlug(e.target.value)}
            className="mt-2 w-full rounded-lg border border-rule bg-white px-3 py-2 text-sm text-ink"
          >
            <option value="">No event</option>
            {events.map((ev) => (
              <option key={ev.slug} value={ev.slug}>
                {ev.title}
                {ev.programSlug ? ` · ${ev.programSlug}` : ""}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={nativeEnroll}
            onChange={(e) => setNativeEnroll(e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
          <span className="text-sm text-ink">
            Cohort sign-up form{" "}
            <span className="text-ink-faint">
              — the MASS-style form: name + email + cohort date, enrolls on the spot. Needs at
              least one cohort date below.
            </span>
          </span>
        </label>

        {nativeEnroll && (
          <div className="space-y-3 rounded-lg border border-rule p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-[0.1em] text-ink-soft">Cohort dates</p>
              <button
                type="button"
                onClick={() => setSessions((p) => [...p, { id: "", label: "" }])}
                className={buttonClass("secondary", "sm")}
              >
                + Add date
              </button>
            </div>
            {sessions.length === 0 && (
              <p className="text-sm text-ink-faint">Add the date the cohort starts — it shows as the pick-a-date option.</p>
            )}
            {sessions.map((x, i) => (
              <div key={i} className="flex flex-wrap items-start gap-2">
                <input
                  type="date"
                  value={x.id}
                  onChange={(e) => updateSession(i, { id: e.target.value })}
                  className={`${fieldInput} min-w-[9.5rem] flex-[0_0_38%] font-mono`}
                />
                <input
                  type="text"
                  placeholder="Cohort starts Saturday, August 29, 2026"
                  value={x.label}
                  onChange={(e) => updateSession(i, { label: e.target.value })}
                  className={`${fieldInput} min-w-[12rem] flex-1`}
                />
                <button
                  type="button"
                  onClick={() => setSessions((p) => p.filter((_, idx) => idx !== i))}
                  className={`${buttonClass("ghost", "sm")} shrink-0`}
                  aria-label="Remove cohort date"
                >
                  ✕
                </button>
              </div>
            ))}
            <Field label="Button label" hint='e.g. "Enroll in MASS"'>
              <input
                type="text"
                placeholder="Enroll"
                value={enrollCtaLabel}
                onChange={(e) => setEnrollCtaLabel(e.target.value)}
                className={fieldInput}
              />
            </Field>
          </div>
        )}

        <Field
          label="Course"
          hint="Signups are enrolled in this course. Leave blank to use the page slug. If no course with this slug exists, one is created for you (set its schedule in Manage Courses)."
        >
          <input
            type="text"
            placeholder={slug || "mass-fall-2026"}
            value={trackSlug}
            onChange={(e) => setTrackSlug(e.target.value)}
            className={`${fieldInput} font-mono`}
          />
        </Field>

        <Field
          label="Eventbrite event ID"
          hint="optional — when set, the page embeds Eventbrite registration instead of the email form. Registrants are auto-provisioned into the track above."
        >
          <input
            type="text"
            placeholder="1234567890123"
            value={eventbriteEventId}
            onChange={(e) => setEventbriteEventId(e.target.value)}
            className={`${fieldInput} font-mono`}
          />
        </Field>

        <Field
          label="Embed height (px)"
          hint="optional — height of the inline Eventbrite form. Blank = default (520). Tune to fit without scroll or wasted space."
        >
          <input
            type="number"
            min={200}
            placeholder="520"
            value={embedHeight}
            onChange={(e) => setEmbedHeight(e.target.value)}
            className={`${fieldInput} max-w-[140px] font-mono`}
          />
        </Field>
      </FormSection>

      {/* ── Schedule ── */}
      <FormSection title="Schedule" count={schedule.length} className="space-y-4">

        {schedule.length === 0 && (
          <p className="text-sm text-ink-faint">No schedule rows. Add one to show a schedule block.</p>
        )}

        <div className="space-y-3">
          {schedule.map((s, i) => (
            <div key={i} className="flex items-start gap-2">
              <input
                type="text"
                placeholder="Label (e.g. Week 1)"
                value={s.label}
                onChange={(e) => updateSchedule(i, { label: e.target.value })}
                className={`${fieldInput} flex-[0_0_38%]`}
              />
              <input
                type="text"
                placeholder="Title (e.g. Build your first game)"
                value={s.title}
                onChange={(e) => updateSchedule(i, { title: e.target.value })}
                className={fieldInput}
              />
              <button
                type="button"
                onClick={() => setSchedule((p) => p.filter((_, idx) => idx !== i))}
                className={`${buttonClass("ghost", "sm")} shrink-0`}
                aria-label="Remove schedule row"
              >
                ✕
              </button>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setSchedule((p) => [...p, { label: "", title: "" }])}
          className={`${buttonClass("secondary", "sm")} self-start`}
        >
          + Add row
        </button>
      </FormSection>

      {/* ── Content sections ── */}
      <FormSection title="Content sections" count={bodySections.length} className="space-y-4">
        <p className="text-sm text-ink-faint">
          Short blocks under the form — an accent heading and a paragraph, like MASS&apos;s
          &ldquo;Why it matters&rdquo; and &ldquo;What you&apos;ll build&rdquo;.
        </p>
        <div className="space-y-4">
          {bodySections.map((x, i) => (
            <div key={i} className="rounded-lg border border-rule p-4 space-y-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Why it matters"
                  value={x.heading}
                  onChange={(e) => updateSection(i, { heading: e.target.value })}
                  className={fieldInput}
                />
                <button
                  type="button"
                  onClick={() => setBodySections((p) => p.filter((_, idx) => idx !== i))}
                  className={`${buttonClass("ghost", "sm")} shrink-0`}
                  aria-label="Remove section"
                >
                  ✕
                </button>
              </div>
              <textarea
                rows={3}
                placeholder="A few sentences. Blank line = paragraph, - bullets, **bold**."
                value={x.body}
                onChange={(e) => updateSection(i, { body: e.target.value })}
                className={`${fieldInput} resize-y`}
              />
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={Boolean(x.emphasis)}
                  onChange={(e) => {
                    // One band per page: ticking a section unticks the others.
                    const on = e.target.checked;
                    setBodySections((p) =>
                      p.map((s, idx) => ({ ...s, emphasis: on && idx === i })),
                    );
                  }}
                  className="mt-1"
                />
                <span>
                  Feature this section
                  <span className="block text-xs text-ink-faint">
                    Renders on the program&apos;s dark color — the spine of a long page. One
                    per page; ticking this unticks any other.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={Boolean(x.beforeSignup)}
                  onChange={(e) => updateSection(i, { beforeSignup: e.target.checked })}
                  className="mt-1"
                />
                <span>
                  Show above the signup form
                  <span className="block text-xs text-ink-faint">
                    For the section that sells the course. On phones the form still comes last.
                  </span>
                </span>
              </label>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setBodySections((p) => [...p, { heading: "", body: "" }])}
          className={`${buttonClass("secondary", "sm")} self-start`}
        >
          + Add section
        </button>
      </FormSection>

      {/* ── Instructor ── */}
      <FormSection title="Instructor" className="space-y-5">
        <p className="text-sm text-ink-faint">
          The headshot + bio card at the bottom. Leave the name blank to hide it.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Name">
            <input
              type="text"
              placeholder="Angel Aviles"
              value={instructor.name}
              onChange={(e) => setInstructor((p) => ({ ...p, name: e.target.value }))}
              className={fieldInput}
            />
          </Field>
          <Field label="Role" hint='e.g. "Your Coach"'>
            <input
              type="text"
              placeholder="Your Coach"
              value={instructor.role}
              onChange={(e) => setInstructor((p) => ({ ...p, role: e.target.value }))}
              className={fieldInput}
            />
          </Field>
        </div>
        <Field label="Bio">
          <textarea
            rows={3}
            value={instructor.bio}
            onChange={(e) => setInstructor((p) => ({ ...p, bio: e.target.value }))}
            className={`${fieldInput} resize-y`}
          />
        </Field>
        <Field label="Photo" hint="square headshot works best">
          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="https://…/headshot.jpg"
              value={instructor.photoUrl}
              onChange={(e) => setInstructor((p) => ({ ...p, photoUrl: e.target.value }))}
              className={fieldInput}
            />
            <label className={`${buttonClass("secondary", "sm")} shrink-0 cursor-pointer`}>
              {uploadingInstructor ? "Uploading…" : "Upload"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={uploadingInstructor}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  setUploadingInstructor(true);
                  try {
                    const fd = new FormData();
                    fd.set("file", await compressImage(file));
                    const res = await uploadLandingImageAction(fd);
                    if (res.success) setInstructor((p) => ({ ...p, photoUrl: res.url }));
                  } finally {
                    setUploadingInstructor(false);
                  }
                }}
              />
            </label>
            {libraryButton("instructor")}
          </div>
          {libraryPanel("instructor", (url) => setInstructor((p) => ({ ...p, photoUrl: url })))}
        </Field>
      </FormSection>

      {/* ── Secondary CTA ── */}
      <FormSection title="Secondary link" className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Link label">
            <input
              type="text"
              placeholder="Read the full curriculum"
              value={secondaryCtaLabel}
              onChange={(e) => setSecondaryCtaLabel(e.target.value)}
              className={fieldInput}
            />
          </Field>
          <Field label="Link URL">
            <input
              type="text"
              placeholder="https://…"
              value={secondaryCtaUrl}
              onChange={(e) => setSecondaryCtaUrl(e.target.value)}
              className={fieldInput}
            />
          </Field>
        </div>
      </FormSection>

      {/* ── Partners ── */}
      <FormSection title="Partner logos" count={partners.length} className="space-y-4">

        {partners.length === 0 && (
          <p className="text-sm text-ink-faint">No partners. Add an image logo or a text wordmark.</p>
        )}

        <div className="space-y-4">
          {partners.map((p, i) => (
            <div key={i} className="rounded-lg border border-rule p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="inline-flex rounded-lg border border-rule p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => updatePartner(i, { kind: "wordmark" })}
                    className={`rounded px-2.5 py-1 font-medium transition-colors ${
                      p.kind === "wordmark" ? "bg-ink text-white" : "text-ink-soft hover:text-ink"
                    }`}
                  >
                    Wordmark
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePartner(i, { kind: "image" })}
                    className={`rounded px-2.5 py-1 font-medium transition-colors ${
                      p.kind === "image" ? "bg-ink text-white" : "text-ink-soft hover:text-ink"
                    }`}
                  >
                    Image
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setPartners((prev) => prev.filter((_, idx) => idx !== i))}
                  className={buttonClass("ghost", "sm")}
                  aria-label="Remove partner"
                >
                  ✕
                </button>
              </div>

              {p.kind === "image" ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Image">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="https://…/logo.png"
                        value={p.src}
                        onChange={(e) => updatePartner(i, { src: e.target.value })}
                        className={fieldInput}
                      />
                      <label className={`${buttonClass("secondary", "sm")} shrink-0 cursor-pointer`}>
                        {uploadingPartner === i ? "Uploading…" : "Upload"}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/svg+xml"
                          className="sr-only"
                          disabled={uploadingPartner !== null}
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (!file) return;
                            setUploadingPartner(i);
                            try {
                              const fd = new FormData();
                              // SVG logos pass through untouched; raster logos compress.
                              fd.set("file", file.type === "image/svg+xml" ? file : await compressImage(file));
                              const res = await uploadLandingImageAction(fd);
                              if (res.success) updatePartner(i, { src: res.url });
                            } finally {
                              setUploadingPartner(null);
                            }
                          }}
                        />
                      </label>
                      {libraryButton(`partner-${i}`)}
                    </div>
                    {libraryPanel(`partner-${i}`, (url) => updatePartner(i, { src: url }))}
                  </Field>
                  <Field label="Alt text">
                    <input
                      type="text"
                      placeholder="Black Girls Code"
                      value={p.alt}
                      onChange={(e) => updatePartner(i, { alt: e.target.value })}
                      className={fieldInput}
                    />
                  </Field>
                </div>
              ) : (
                <Field label="Wordmark text">
                  <input
                    type="text"
                    placeholder="BLACK GIRLS CODE"
                    value={p.label}
                    onChange={(e) => updatePartner(i, { label: e.target.value })}
                    className={fieldInput}
                  />
                </Field>
              )}

              <Field label="Height (px)" hint="optional">
                <input
                  type="number"
                  min={1}
                  placeholder={p.kind === "image" ? "36" : "26"}
                  value={p.height}
                  onChange={(e) => updatePartner(i, { height: e.target.value })}
                  className={`${fieldInput} max-w-[120px]`}
                />
              </Field>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setPartners((p) => [...p, emptyPartner()])}
          className={`${buttonClass("secondary", "sm")} self-start`}
        >
          + Add partner
        </button>
      </FormSection>

      {/* ── Media & footer ── */}
      <FormSection title="Media & footer" className="space-y-5">
        <Field label="Logo" hint="optional — the program's own lockup, above the headline">
          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="https://…/logo.png"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              className={fieldInput}
            />
            <label className={`${buttonClass("secondary", "sm")} shrink-0 cursor-pointer`}>
              {uploadingLogo ? "Uploading…" : "Upload"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/svg+xml"
                className="sr-only"
                disabled={uploadingLogo}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  setUploadingLogo(true);
                  setLogoUploadError(null);
                  try {
                    const fd = new FormData();
                    // SVG has no raster to compress and compressImage would
                    // flatten it; send it as-is.
                    fd.set("file", file.type === "image/svg+xml" ? file : await compressImage(file));
                    const res = await uploadLandingImageAction(fd);
                    if (res.success) setLogoUrl(res.url);
                    else setLogoUploadError(res.error);
                  } catch {
                    setLogoUploadError("Upload failed. Please try again.");
                  } finally {
                    setUploadingLogo(false);
                  }
                }}
              />
            </label>
            {libraryButton("logo")}
          </div>
          {logoUploadError && (
            <p className="mt-1.5 text-xs text-red-600">{logoUploadError}</p>
          )}
          {libraryPanel("logo", setLogoUrl)}
        </Field>

        <Field label="Hero image" hint="optional — fills the right panel">
          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="https://…/hero.jpg"
              value={heroImageUrl}
              onChange={(e) => setHeroImageUrl(e.target.value)}
              className={fieldInput}
            />
            <label className={`${buttonClass("secondary", "sm")} shrink-0 cursor-pointer`}>
              {uploadingHero ? "Uploading…" : "Upload"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
                className="sr-only"
                disabled={uploadingHero}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  setUploadingHero(true);
                  setHeroUploadError(null);
                  try {
                    const fd = new FormData();
                    fd.set("file", await compressImage(file));
                    const res = await uploadLandingImageAction(fd);
                    if (res.success) setHeroImageUrl(res.url);
                    else setHeroUploadError(res.error);
                  } catch {
                    setHeroUploadError("Upload failed. Please try again.");
                  } finally {
                    setUploadingHero(false);
                  }
                }}
              />
            </label>
            {libraryButton("hero")}
          </div>
          {heroUploadError && (
            <p className="mt-1.5 text-xs text-red-600">{heroUploadError}</p>
          )}
          {libraryPanel("hero", setHeroImageUrl)}
        </Field>

        <Field label="Footer text">
          <input
            type="text"
            placeholder="© 2026 BCC Academy"
            value={footerText}
            onChange={(e) => setFooterText(e.target.value)}
            className={fieldInput}
          />
        </Field>
      </FormSection>

      {/* ── SEO ── */}
      <FormSection title="SEO" className="space-y-5">
        <Field label="Meta title" hint="falls back to the headline">
          <input
            type="text"
            value={metaTitle}
            onChange={(e) => setMetaTitle(e.target.value)}
            className={fieldInput}
          />
        </Field>

        <Field label="Meta description" hint="falls back to the subhead">
          <textarea
            rows={2}
            value={metaDescription}
            onChange={(e) => setMetaDescription(e.target.value)}
            className={`${fieldInput} resize-y`}
          />
        </Field>
      </FormSection>

      {/* ── Signup form ── */}
      <FormSection title="Signup form" className="space-y-5">
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={hideAgeZip}
            onChange={(e) => setHideAgeZip(e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
          <span className="text-sm text-ink">
            Hide age and ZIP{" "}
            <span className="text-ink-faint">
              — drops those two questions from this page&apos;s signup form. Use it when they
              don&apos;t apply, such as an internal staff cohort.
            </span>
          </span>
        </label>

        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={enrollOnSignup}
            onChange={(e) => setEnrollOnSignup(e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
          <span className="text-sm text-ink">
            Enroll on signup{" "}
            <span className="text-ink-faint">
              — someone who already has an account is enrolled the moment they sign up, so the
              course is on their dashboard without opening the emailed link. New people are
              still enrolled when they open it.
            </span>
          </span>
        </label>
      </FormSection>

      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className={`${buttonClass("primary", "md")} flex-1`}
        >
          {pending ? "Saving…" : isEdit ? "Save changes" : "Create landing page"}
        </button>
        {isEdit && previewSlug && (
          <a
            href={`/${programSlug || "bcc"}/${previewSlug}`}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass("secondary", "md")}
          >
            Preview ↗
          </a>
        )}
      </div>
    </form>
  );
}
