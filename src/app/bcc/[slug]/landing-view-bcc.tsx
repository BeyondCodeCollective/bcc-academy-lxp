import type { CSSProperties } from "react";
import { BccAppHeader } from "@/components/bcc/app-header";
import { BccSiteHeader } from "@/components/events/bcc-site-header";
import { BccSiteFooter } from "@/components/events/bcc-site-footer";
import { bccFontClass } from "@/components/events/bcc-font";
import type { LandingPage, LandingSection } from "@/lib/landing-pages";
import type { LinkedEvent } from "@/lib/events-server";
import { CampEmailForm } from "../_components/camp-email-form";
import { CampEnrollForm } from "../_components/camp-enroll-form";
import { SeatForm } from "../_components/seat-form";
import { isGoogleSignInEnabled } from "@/lib/auth/google-sign-in";
import { CampEventbriteRegister } from "../_components/camp-eventbrite-register";
import { HeroVideo } from "../_components/hero-video";
import { MobileRegisterBar } from "../_components/mobile-register-bar";
import { RichText } from "../_components/rich-text";
import { UpcomingDates } from "../_components/upcoming-dates";

// The event landing page on BCC hosts, in the shared BCC shell (header, cream ground, flat cards,
// display type). Same page data and the same signup forms as LandingView; only the rendering
// differs. Styles live in globals.css under [data-bcc-landing]. BGC hosts never reach this file.

const INK = "#000000";
const COBALT = "#0048ff";

export function BccLandingView({
  page,
  events,
  signedIn,
  datesOnly,
  hasOtherSignup,
  formLast,
  companion,
  stickyCta,
}: {
  page: LandingPage;
  events: LinkedEvent[];
  signedIn: boolean;
  datesOnly: boolean;
  hasOtherSignup: boolean;
  formLast: boolean;
  companion?: { slug: string; label: string };
  stickyCta: { label: string; href?: string } | null;
}) {
  const sections = page.bodySections;
  const plain = sections.filter((s) => !s.emphasis);
  const emphasis = sections.filter((s) => s.emphasis);
  const isVideo = !!page.heroImageUrl && /\.(mp4|webm|mov|m4v)(\?|$)/i.test(page.heroImageUrl);
  const heroCta = stickyCta?.href ?? "#signup";
  const heroCtaLabel = stickyCta?.label ?? "Sign up";

  const section = (s: LandingSection, i: number) => (
    <div key={i} className={i === 0 ? "" : "bcc-lp-sec"}>
      <h2 className="bcc-lp-h2">{s.heading}</h2>
      <RichText text={s.body} className="bcc-lp-body" />
    </div>
  );

  const form = (
    <aside id="signup" className="bcc-lp-card bcc-lp-form scroll-mt-8" data-long={formLast ? "" : undefined}>
      {page.formLabel && <p className="bcc-lp-mono bcc-lp-cobalt">{page.formLabel}</p>}
      <div className={page.formLabel ? "mt-4" : ""}>
        {datesOnly ? (
          <UpcomingDates events={events} ink={INK} accent={COBALT} onAccent="#fffdf7" />
        ) : page.comingSoon ? (
          <CampEnrollForm ink={INK} slug={page.slug} sessions={[]} accent={COBALT} ctaLabel="Notify me" comingSoon hideAgeZip={page.hideAgeZip} />
        ) : page.applyUrl ? (
          <a href={page.applyUrl} className="bcc-lp-btn">
            {page.applyCtaLabel ?? "Apply now"} <span aria-hidden="true">→</span>
          </a>
        ) : page.eventbriteEventId ? (
          <CampEventbriteRegister ink={INK} eventId={page.eventbriteEventId} accent={COBALT} height={page.embedHeight} />
        ) : page.nativeEnroll && !companion && page.signupQuestions.length === 0 ? (
          <SeatForm
            slug={page.slug}
            sessions={page.sessions}
            ctaLabel={page.enrollCtaLabel}
            hideAgeZip={page.hideAgeZip}
            googleEnabled={isGoogleSignInEnabled()}
          />
        ) : page.nativeEnroll ? (
          <CampEnrollForm
            ink={INK}
            slug={page.slug}
            sessions={page.sessions}
            questions={page.signupQuestions}
            accent={COBALT}
            ctaLabel={page.enrollCtaLabel}
            companion={companion}
            hideAgeZip={page.hideAgeZip}
          />
        ) : (
          <CampEmailForm ink={INK} accent={COBALT} trackSlug={page.trackSlug} />
        )}
      </div>
    </aside>
  );

  return (
    <div
      data-events-skin="bcc"
      data-bcc-landing
      {...(signedIn ? { "data-bcc-col-page": "" } : {})}
      className={`flex min-h-screen flex-col bg-[var(--bcc-cream)] text-black ${bccFontClass}`}
      style={{ "--primary": COBALT } as CSSProperties}
    >
      {signedIn ? <BccAppHeader /> : <BccSiteHeader signedIn={false} current="events" />}
      <main className={`flex-1 ${stickyCta ? "max-md:pb-24" : ""}`}>
        <section className="bcc-lp-hero">
          <div className={`bcc-lp-wrap bcc-lp-herogrid ${page.heroImageUrl ? "" : "bcc-lp-herosolo"}`}>
            <div>
              {page.logoUrl && !page.heroImageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={page.logoUrl} alt="" className="mb-6 h-auto max-h-24 w-auto max-w-[200px] object-contain object-left" />
              )}
              {(page.eyebrow || page.headerLabel) && (
                <p className="bcc-lp-mono bcc-lp-cobalt">{[page.headerLabel, page.eyebrow].filter(Boolean).join(" · ")}</p>
              )}
              <h1 className="bcc-lp-h1">
                {page.headline.split("\n").map((line, i) => (
                  <span key={i} className={i === 0 ? undefined : "bcc-lp-h1-sub"}>
                    {line}
                  </span>
                ))}
              </h1>
              {page.subhead && <RichText text={page.subhead} className="bcc-lp-lead" />}
              <div className="mt-7 flex flex-wrap gap-3">
                {stickyCta && (
                  <a href={heroCta} className="bcc-lp-btn">
                    {heroCtaLabel} <span aria-hidden="true">→</span>
                  </a>
                )}
                {page.secondaryCtaLabel && page.secondaryCtaUrl && !companion && (
                  <a href={page.secondaryCtaUrl} target="_blank" rel="noopener noreferrer" className="bcc-lp-btn bcc-lp-btn-sec">
                    {page.secondaryCtaLabel}
                  </a>
                )}
              </div>
            </div>
            {page.heroImageUrl && (
              <div className="bcc-lp-photo" style={page.heroBg ? { background: page.heroBg } : undefined}>
                {isVideo ? (
                  <HeroVideo src={page.heroImageUrl} fit={page.heroFit === "contain" ? "contain" : "cover"} />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={page.heroImageUrl} alt="" className={page.heroFit === "contain" ? "object-contain" : "object-cover"} />
                )}
              </div>
            )}
          </div>
        </section>

        {emphasis.length > 0 && (
          <div className="bcc-lp-wrap">
            {emphasis.map((s, i) => (
              <div key={i} className="bcc-lp-card bcc-lp-band">
                <h2 className="bcc-lp-h2">{s.heading}</h2>
                <RichText text={s.body} className="bcc-lp-body" />
              </div>
            ))}
          </div>
        )}

        <div className="bcc-lp-wrap bcc-lp-body-grid">
          <div className="bcc-lp-main">
            {events.length > 0 && hasOtherSignup && <UpcomingDates events={events} ink={INK} accent={COBALT} onAccent="#fffdf7" />}
            {page.schedule.length > 0 && (
              <ul className="bcc-lp-takes">
                {page.schedule.map((item) => (
                  <li key={item.label}>
                    <span className="bcc-lp-mono bcc-lp-cobalt">{item.label}</span>
                    <b>{item.title}</b>
                  </li>
                ))}
              </ul>
            )}
            {plain.map(section)}
            {page.instructor && (
              <div className="bcc-lp-card bcc-lp-instructor">
                {page.instructor.photoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={page.instructor.photoUrl} alt={page.instructor.name} />
                )}
                <div>
                  {page.instructor.role && <p className="bcc-lp-mono bcc-lp-cobalt">{page.instructor.role}</p>}
                  <p className="bcc-lp-name">{page.instructor.name}</p>
                  <p className="mt-2 text-[0.9375rem]">{page.instructor.bio}</p>
                </div>
              </div>
            )}
          </div>
          {form}
        </div>

        {page.partners.length > 0 && (
          <div className="bcc-lp-wrap bcc-lp-partners">
            <p className="bcc-lp-mono">Presented in partnership with</p>
            <div className="mt-4 flex flex-wrap items-center gap-6">
              {page.partners.map((p, i) =>
                p.kind === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={i} src={p.src} alt={p.alt} style={{ height: `${p.height ?? 36}px`, width: "auto" }} />
                ) : (
                  <span key={i} className="bcc-lp-name">{p.label}</span>
                ),
              )}
            </div>
          </div>
        )}
        {page.footerText && (
          <div className="bcc-lp-wrap">
            <p className="bcc-lp-mono bcc-lp-legal">{page.footerText}</p>
          </div>
        )}
      </main>
      <BccSiteFooter />
      {stickyCta && <MobileRegisterBar label={stickyCta.label} href={stickyCta.href} accent={INK} ink={INK} bg="#fffdf7" />}
    </div>
  );
}
