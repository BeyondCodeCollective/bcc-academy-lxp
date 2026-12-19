import { Resend } from "resend";
import type { ProgramConfig, TrackConfig } from "@/lib/programs/types";
import { isTutorAvailable } from "@/lib/programs";
import { buildGoogleCalendarUrl } from "@/lib/gcal";
import { enqueueContactSync } from "@/lib/contact-sync";
import { digestText, type Digest } from "@/lib/ta-changes";
import type { Org } from "@/lib/programs/org";
import { codeAlongEmailCopy, type CodeAlongEmailInput, type CodeAlongEmailKind } from "@/lib/code-along/notify";
import { emailBrandFor, fromAddressFor, hostSkinFor, type HostSkin } from "@/lib/email-brand";

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

const FROM_ADDRESS =
  process.env.RESEND_FROM_ADDRESS ?? "BCC Academy <noreply@mail.bccacademy.io>";

/** Shared wearebcc.org-branded frame for sign-in and welcome mail. */
function bccHostShell(skin: HostSkin, bodyHtml: string): string {
  return `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:520px;margin:0 auto;background:#fffdf7;">
  <div style="background:${skin.cobalt};padding:24px;text-align:center;" bgcolor="${skin.cobalt}">
    <img src="${skin.logoUrl}" alt="${skin.orgName}" width="120" height="63" style="display:block;margin:0 auto;border:0;outline:none;text-decoration:none;" />
  </div>
  <div style="height:6px;background:${skin.green};" bgcolor="${skin.green}"></div>
  <div style="padding:32px 24px;">
${bodyHtml}
  </div>
  <div style="padding:20px 24px 24px;border-top:1px solid #ececec;">
    <p style="margin:0;font-size:12px;line-height:1.55;color:#666;">
      <strong style="color:#2d2d2d;">${skin.orgName}</strong> · <a href="${skin.siteUrl}" style="color:${skin.cobalt};text-decoration:none;font-weight:600;">${skin.siteLabel}</a>
    </p>
  </div>
</div>`;
}

function bccCta(skin: HostSkin, href: string, label: string): string {
  return `<div style="text-align:center;margin:0 0 28px;">
      <a href="${href}" style="display:inline-block;padding:14px 36px;background:${skin.cobalt};color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;letter-spacing:0.02em;">${label}</a>
    </div>`;
}

function bccSignInContent(skin: HostSkin, magicLink: string, otpCode?: string): { html: string; text: string } {
  const codeHtml = otpCode
    ? `<p style="margin:0 0 8px;font-size:13px;color:#555;text-align:center;">Link not working? Type this code on the sign-in page.</p>
    <p style="margin:0 0 28px;font-size:26px;font-weight:700;letter-spacing:0.2em;text-align:center;color:#1a1a1a;">${otpCode}</p>`
    : "";
  const html = bccHostShell(
    skin,
    `    <p style="margin:0 0 8px;font-size:22px;font-weight:700;color:#1a1a1a;">Here is your sign-in link.</p>
    <p style="margin:0 0 28px;font-size:15px;line-height:1.6;color:#444;">Use the button to sign in. The link works for 24 hours.</p>
    ${bccCta(skin, magicLink, "Sign in")}
    ${codeHtml}
    <p style="margin:0;font-size:12px;color:#777;line-height:1.5;">Didn't ask for this? Ignore this email and nothing happens. Questions? Write to <a href="mailto:${skin.supportEmail}" style="color:${skin.cobalt};">${skin.supportEmail}</a>.</p>`,
  );
  const text = `Here is your ${skin.orgName} sign-in link.

${magicLink}
${otpCode ? `\nLink not working? Type this code on the sign-in page: ${otpCode}\n` : ""}
The link works for 24 hours. Didn't ask for this? Ignore this email. Questions: ${skin.supportEmail}`;
  return { html, text };
}

export async function sendSignInEmail({
  to,
  org,
  magicLink,
  programName,
  otpCode,
}: {
  to: string;
  /** Owning organization (programs.org); picks the footer and from-name. Defaults to BCC. */
  org?: Org | null;
  magicLink: string;
  programName: string;
  /** Same OTP the link carries, rendered as a typeable code — the fallback
   *  that survives prefetchers, link scanners, and cross-device opens.
   *  Omitted on the Supabase-OTP fallback path (no code available). */
  otpCode?: string;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping sign-in email");
    return;
  }
  const codeBlock = otpCode
    ? `
    <p style="margin:0 0 8px;font-size:13px;color:#555;text-align:center;">Link not working? Enter this code on the sign-in page instead:</p>
    <p style="margin:0 0 28px;font-size:26px;font-weight:700;letter-spacing:0.2em;text-align:center;color:#1a1a1a;">${otpCode}</p>`
    : "";
  const skin = hostSkinFor(org, magicLink);
  if (skin) {
    const { error } = await resend.emails.send({
      from: `${skin.fromName} <${fromAddressFor(FROM_ADDRESS, org).match(/<([^>]+)>/)?.[1] ?? FROM_ADDRESS}>`,
      to,
      subject: "Your Beyond Code Collective sign-in link",
      ...bccSignInContent(skin, magicLink, otpCode),
    });
    if (error) {
      console.error("[email] sendSignInEmail failed:", JSON.stringify(error));
      throw new Error("Failed to send sign-in email");
    }
    return;
  }
  const { error } = await resend.emails.send({
    from: fromAddressFor(FROM_ADDRESS, org),
    to,
    subject: `Your ${programName} sign-in link`,
    html: `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;">
  <div style="background:#1a1a1a;padding:28px 24px;text-align:center;">
    <p style="margin:0;font-size:24px;font-weight:700;letter-spacing:-0.02em;text-transform:uppercase;color:#ffffff;">${programName}</p>
  </div>
  <div style="padding:32px 24px;">
    <p style="margin:0 0 8px;font-size:22px;font-weight:700;color:#1a1a1a;">You're almost in.</p>
    <p style="margin:0 0 28px;font-size:15px;line-height:1.6;color:#555;">Click the button below to sign in and open your portal. This link expires in 24 hours.</p>
    <div style="text-align:center;margin:0 0 28px;">
      <a href="${magicLink}" style="display:inline-block;padding:14px 36px;background:#1a1a1a;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:15px;letter-spacing:0.02em;">Open my portal →</a>
    </div>${codeBlock}
    <p style="margin:0;font-size:12px;color:#999;line-height:1.5;">If you didn't request this, you can safely ignore this email. Questions? Reply here or email <a href="mailto:info@bccacademy.io" style="color:#1a1a1a;">info@bccacademy.io</a>.</p>
  </div>
</div>`,
  });
  if (error) {
    console.error("[email] sendSignInEmail failed:", JSON.stringify(error));
    throw new Error("Failed to send sign-in email");
  }
}

/** Cohort invite — one-click link to /invite/<token> that signs the student
 *  in on click (no expiry). Sent in bulk by the super-admin invite tool. */
type InviteEmailContent = { subject: string; text: string; html: string };

/** Shared dark-header shell. The header shows the program/org brand (white-
 *  label — BCC Academy is the infrastructure, not the brand on student email). */
// Absolute, production origin for anything an email has to load or link to.
// Never the request origin: a preview deployment is auth-gated, so a logo
// sourced from one renders as a broken image in the recipient's inbox forever.
const PUBLIC_ORIGIN = "https://bccacademy.io";

function inviteShell(brand: string, bodyHtml: string, org?: Org | null): string {
  const b = emailBrandFor(org);
  const logo = b.logoPath
    ? `<img src="${PUBLIC_ORIGIN}${b.logoPath}" alt="${b.orgName}" width="120" height="63" style="display:block;margin:0 auto 20px;border:0;outline:none;text-decoration:none;" />\n    `
    : "";
  return `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;">
  <div style="background:#1a1a1a;padding:24px;text-align:center;" bgcolor="#1a1a1a">
    ${logo}<p style="margin:0;font-size:24px;font-weight:700;letter-spacing:-0.02em;text-transform:uppercase;color:#ffffff;">${brand}</p>
  </div>
  <div style="padding:32px 24px;">
${bodyHtml}
  </div>
  <div style="padding:20px 24px 24px;border-top:1px solid #ededed;">
    <p style="margin:0 0 6px;font-size:12px;line-height:1.55;color:#888;">
      <strong style="color:#555;">${b.orgName}</strong> ${b.blurb}
    </p>
    <p style="margin:0;font-size:12px;color:#888;">
      <a href="${b.siteUrl}" style="color:#1a1a1a;font-weight:600;text-decoration:none;">${b.siteLabel}</a>
    </p>
  </div>
</div>`;
}

function ctaButton(inviteLink: string, label: string): string {
  return `<div style="text-align:center;margin:0 0 28px;">
      <a href="${inviteLink}" style="display:inline-block;padding:14px 36px;background:#1a1a1a;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:15px;letter-spacing:0.02em;">${label}</a>
    </div>`;
}

/** Upskill Bahamas summer-2026 campaign copy (provided by the team). The
 *  generic per-person one-click link is injected as the CTA. */
function forteSummerInvite(programName: string, inviteLink: string): InviteEmailContent {
  return {
    subject: "UpSkill Bahamas: Foundations of AI & Digital Skills Summer Programming",
    text: `Hello!

ICYMI — here's a note to make sure you have all the details on an update to your Upskill Bahamas Foundations of AI & Digital Skills program!

Here's the update:
Your course content has a new home! We've moved everything into one learning portal, and brought all your existing course content with it, plus new summer sessions we're releasing just in time for the season.

Everything is:
• Self-paced
• Completely free
• Built to meet you where you are

Access your new portal here (one click, no password needed):
${inviteLink}

If you have any trouble logging in or finding your courses, please email info@bccacademy.io and we'll help you out.

We're excited for you to keep building real AI and digital skills this summer!

Best,
The Beyond Code Team`,
    html: inviteShell(programName, `    <p style="margin:0 0 16px;font-size:16px;color:#1a1a1a;">Hello!</p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#555;">ICYMI — here's a note to make sure you have all the details on an update to your <strong>Upskill Bahamas Foundations of AI &amp; Digital Skills</strong> program!</p>
    <p style="margin:0 0 8px;font-size:15px;line-height:1.6;color:#555;"><strong>Here's the update:</strong></p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#555;">Your course content has a new home! We've moved everything into one learning portal, and brought all your existing course content with it, plus new summer sessions we're releasing just in time for the season.</p>
    <p style="margin:0 0 8px;font-size:15px;line-height:1.6;color:#555;">Everything is:</p>
    <ul style="margin:0 0 24px;padding-left:20px;font-size:15px;line-height:1.7;color:#555;">
      <li>Self-paced</li>
      <li>Completely free</li>
      <li>Built to meet you where you are</li>
    </ul>
    ${ctaButton(inviteLink, "Access your portal →")}
    <p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:#777;">If you have any trouble logging in or finding your courses, please email <a href="mailto:info@bccacademy.io" style="color:#1a1a1a;">info@bccacademy.io</a> and we'll help you out.</p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#555;">We're excited for you to keep building real AI and digital skills this summer!</p>
    <p style="margin:0;font-size:15px;line-height:1.6;color:#555;">Best,<br/>The Beyond Code Team</p>`),
  };
}

/** Default invite copy for any program without a campaign-specific template. */
function genericInvite(
  title: string,
  inviteLink: string,
  brandName?: string,
  org?: Org | null,
): InviteEmailContent {
  // `title` is the course name when known (a program can run several courses
  // at once, and course-less subjects made two different invites identical);
  // `brandName` keeps the email shell branded with the program.
  return {
    subject: `You're invited to ${title}`,
    text: `Welcome to ${title}.

Your spot is ready. Open your dashboard — no password needed:

${inviteLink}

If you didn't expect this, you can ignore it. Questions? Email info@bccacademy.io.`,
    html: inviteShell(brandName ?? title, `    <p style="margin:0 0 8px;font-size:22px;font-weight:700;color:#1a1a1a;">Welcome to ${title}.</p>
    <p style="margin:0 0 28px;font-size:15px;line-height:1.6;color:#555;">Your spot is ready. Click the button below to open your dashboard — no password needed.</p>
    ${ctaButton(inviteLink, "Get started →")}
    <p style="margin:0;font-size:12px;color:#999;line-height:1.5;">If you didn't expect this, you can ignore it. Questions? Reply here or email <a href="mailto:info@bccacademy.io" style="color:#1a1a1a;">info@bccacademy.io</a>.</p>`, org),
  };
}

export async function sendInviteEmail({
  to,
  org,
  inviteLink,
  programName,
  programSlug,
  courseName,
}: {
  to: string;
  /** Owning organization (programs.org); picks the footer and from-name. Defaults to BCC. */
  org?: Org | null;
  inviteLink: string;
  programName: string;
  /** Selects campaign-specific copy. Forte = Upskill Bahamas summer template;
   *  anything else falls back to the generic invite. */
  programSlug?: string;
  /** Course display name. Programs can run several courses at once (two
   *  Catalyst invites looked IDENTICAL — one was for the wrong course and
   *  nobody could tell), so the course leads the subject when known. */
  courseName?: string;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping invite email");
    throw new Error("Email is not configured (RESEND_API_KEY missing)");
  }
  const content =
    programSlug === "forte"
      ? forteSummerInvite(programName, inviteLink)
      : genericInvite(courseName ? `${courseName}` : programName, inviteLink, programName, org);

  const { error } = await resend.emails.send({
    from: fromAddressFor(FROM_ADDRESS, org),
    to,
    subject: content.subject,
    text: content.text,
    html: content.html,
  });
  if (error) {
    console.error("[email] sendInviteEmail failed:", JSON.stringify(error));
    throw new Error("Failed to send invite email");
  }
}

/**
 * Certificate email — sent when an admin issues a certificate of completion.
 * Carries the PUBLIC certificate link (/certificate/<id>, no login) so the
 * family can view, print, and share it. Program-branded like every other
 * student email (white-label: the org is the brand, not BCC Academy).
 */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Acceptance email — sent automatically when a reviewer accepts an
 * application submission. Carries the join link when the application is
 * linked to a course (the applicant is already allowlisted by then).
 */
export async function sendAcceptanceEmail({
  to,
  org,
  name,
  applicationTitle,
  joinUrl,
}: {
  to: string;
  /** Owning organization (programs.org); picks the footer and from-name. Defaults to BCC. */
  org?: Org | null;
  name: string;
  applicationTitle: string;
  /** Absent when the application has no linked course yet. */
  joinUrl?: string;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping acceptance email");
    return;
  }
  const first = name.split(" ")[0] || "there";
  const joinBlock = joinUrl
    ? `\n\nYour next step is to join the course portal:\n${joinUrl}\n\nUse this email address when you sign in.`
    : "\n\nWe'll follow up shortly with your next steps.";
  const text = `Hi ${first},\n\nGreat news — your application to ${applicationTitle} has been accepted. We're excited to have you.${joinBlock}\n\nSee you soon,\nThe team`;
  const html = `
    <div style="font-family:-apple-system,Segoe UI,sans-serif;max-width:520px;margin:0 auto;color:#1a1a1a;">
      <p>Hi ${escapeHtml(first)},</p>
      <p>Great news — your application to <strong>${escapeHtml(applicationTitle)}</strong> has been accepted. We're excited to have you.</p>
      ${
        joinUrl
          ? `<p>Your next step is to join the course portal:</p>
             <p><a href="${joinUrl}" style="display:inline-block;background:#1a1a1a;color:#ffffff;padding:12px 24px;text-decoration:none;border-radius:8px;font-weight:600;">Join the course</a></p>
             <p style="color:#555;font-size:13px;">Use this email address when you sign in.</p>`
          : `<p>We'll follow up shortly with your next steps.</p>`
      }
      <p>See you soon,<br/>The team</p>
    </div>`;

  const { error } = await resend.emails.send({
    from: fromAddressFor(FROM_ADDRESS, org),
    to,
    subject: `You're in — ${applicationTitle}`,
    text,
    html,
  });
  if (error) {
    console.error("[email] sendAcceptanceEmail failed:", JSON.stringify(error));
  }
}

export async function sendCertificateEmail({
  to,
  org,
  firstName,
  programName,
  courseName,
  certificateUrl,
}: {
  to: string;
  /** Owning organization (programs.org); picks the footer and from-name. Defaults to BCC. */
  org?: Org | null;
  firstName: string;
  programName: string;
  courseName: string;
  certificateUrl: string;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping certificate email");
    throw new Error("Email is not configured (RESEND_API_KEY missing)");
  }
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const name = firstName.trim();
  const { error } = await resend.emails.send({
    from: fromAddressFor(FROM_ADDRESS, org),
    to,
    subject: `🎉 Certificate of Completion — ${courseName}`,
    text: `Congratulations${name ? `, ${name}` : ""}!

You completed ${courseName} — and your official certificate is ready.

View, print, or share it here (no login needed):
${certificateUrl}

This link is permanent, so it can go on a resume or LinkedIn profile — anyone who clicks it sees the verified certificate.

We're proud of you!
${programName}`,
    // Header banner carries the course name — the credential is the star,
    // the program signs off in the body copy.
    html: inviteShell(
      courseName,
      `    <p style="margin:0 0 6px;font-size:11px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#16a34a;">🎉 Certificate earned</p>
    <p style="margin:0 0 8px;font-size:22px;font-weight:700;color:#1a1a1a;">Congratulations${name ? `, ${esc(name)}` : ""}!</p>
    <p style="margin:0 0 28px;font-size:15px;line-height:1.6;color:#555;">You completed <strong>${esc(courseName)}</strong> — and your official certificate is ready. View it, print it, or share it with the button below. No login needed.</p>
    ${ctaButton(certificateUrl, "View my certificate →")}
    <p style="margin:0;font-size:12px;color:#999;line-height:1.5;">This link is permanent — it can go on a resume or LinkedIn profile, and anyone who clicks it sees the verified certificate. Questions? Reply here or email <a href="mailto:info@bccacademy.io" style="color:#1a1a1a;">info@bccacademy.io</a>.</p>`,
      org,
    ),
  });
  if (error) {
    console.error("[email] sendCertificateEmail failed:", JSON.stringify(error));
    throw new Error("Failed to send certificate email");
  }
}

/** A staff copy of a certificate PDF, sent when one is issued automatically,
 *  so it can be filed or forwarded (e.g. to a partner). Plain text on
 *  purpose: the attachment is the point. */
export async function sendCertificatePdfToStaff({
  to,
  studentName,
  courseName,
  programName,
  fileName,
  pdf,
}: {
  to: string;
  studentName: string;
  courseName: string;
  programName: string;
  fileName: string;
  pdf: Buffer;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set, skipping certificate PDF copy");
    return;
  }
  const { error } = await resend.emails.send({
    from: FROM_ADDRESS,
    to,
    subject: `Certificate issued: ${studentName}, ${courseName}`,
    text: `${studentName} finished ${courseName} (${programName}). Their certificate was issued and emailed to them. The PDF is attached.`,
    attachments: [{ filename: fileName, content: pdf }],
  });
  if (error) console.error("[email] sendCertificatePdfToStaff failed:", JSON.stringify(error));
}

/** Human-readable "when" for an event, in its own timezone with a tz label
 *  (e.g. "Thursday, July 9 · 2:00 PM EDT"). Falls back to UTC if no tz. */
function formatEventWhen(startUtc: string | null, timezone: string | null): string | null {
  if (!startUtc) return null;
  try {
    const d = new Date(startUtc);
    const date = d.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      timeZone: timezone ?? "UTC",
    });
    const time = d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
      timeZone: timezone ?? "UTC",
    });
    return `${date} · ${time}`;
  } catch {
    return null;
  }
}

/** Google Calendar + downloadable .ics links for the registration emails. */
function eventCalendarLinks(opts: {
  origin: string;
  title: string;
  startUtc: string | null;
  endUtc: string | null;
  details: string;
  /** The event's "where" — the portal/invite link, so the calendar entry
   *  always carries the way back in. */
  location?: string;
}): { google: string; ics: string } | null {
  if (!opts.startUtc) return null;
  // Default to a 1-hour block when Eventbrite gives no end time.
  const endUtc =
    opts.endUtc ?? new Date(Date.parse(opts.startUtc) + 3_600_000).toISOString();
  const google = buildGoogleCalendarUrl({
    title: opts.title,
    date: opts.startUtc.slice(0, 10),
    startUtc: opts.startUtc,
    endUtc,
    details: opts.details,
    ...(opts.location ? { location: opts.location } : {}),
  });
  const ics =
    `${opts.origin}/api/calendar/event?` +
    new URLSearchParams({
      title: opts.title,
      start: opts.startUtc,
      end: endUtc,
      details: opts.details,
      ...(opts.location ? { location: opts.location } : {}),
    }).toString();
  return { google, ics };
}

/**
 * Registration confirmation — sent the moment someone registers for an event via
 * the embedded Eventbrite checkout. Carries the DURABLE one-click portal link
 * (/invite/<token>, no expiry — their permanent door back in) plus Add-to-iCal
 * and Add-to-Google-Calendar links. The portal lands them on the holding page;
 * the curriculum stays locked until the start date.
 */
export async function sendEventConfirmationEmail({
  to,
  org,
  firstName,
  programName,
  eventName,
  eventStartUtc,
  eventEndUtc,
  eventTimezone,
  inviteLink,
  origin,
  returning = false,
}: {
  to: string;
  /** Owning organization (programs.org); picks the footer and from-name. Defaults to BCC. */
  org?: Org | null;
  firstName: string;
  programName: string;
  eventName: string;
  eventStartUtc: string | null;
  eventEndUtc: string | null;
  /** Local wall-clock start; accepted for parity with the resolver but display
   *  is derived from eventStartUtc + eventTimezone (correct in any locale). */
  eventStartLocal?: string | null;
  eventTimezone: string | null;
  inviteLink: string;
  origin: string;
  /** Already has an account: skip the "set up your account" first-timer line. */
  returning?: boolean;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping event confirmation email");
    return;
  }
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const when = formatEventWhen(eventStartUtc, eventTimezone);
  const cal = eventCalendarLinks({
    origin,
    title: eventName,
    startUtc: eventStartUtc,
    endUtc: eventEndUtc,
    details: `Your spot for ${eventName}. Enter the portal: ${inviteLink}`,
    location: inviteLink,
  });

  const calRow = cal
    ? `<p style="margin:0 0 8px;font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#999;">Add to your calendar</p>
    <div style="margin:0 0 28px;">
      <a href="${cal.google}" style="display:inline-block;margin:0 8px 8px 0;padding:9px 16px;border:1px solid #e0e0e0;border-radius:8px;color:#1a1a1a;text-decoration:none;font-weight:600;font-size:13px;">Google Calendar</a>
      <a href="${cal.ics}" style="display:inline-block;margin:0 8px 8px 0;padding:9px 16px;border:1px solid #e0e0e0;border-radius:8px;color:#1a1a1a;text-decoration:none;font-weight:600;font-size:13px;">Apple / iCal</a>
    </div>`
    : "";

  const { error } = await resend.emails.send({
    from: fromAddressFor(FROM_ADDRESS, org),
    to,
    subject: `You're registered — ${eventName}`,
    text: `You're registered for ${eventName}.${when ? `\n\nWhen: ${when}` : ""}

Hey${firstName ? ` ${firstName}` : ""}, your spot is saved. ${returning ? "Log in below to get to your course and session details, and save this email: you can use this link to get back into the portal anytime." : "Before you can attend any sessions, you need to log in and set up your account. Click the link below to get started, and save this email: you can use this link to get back into the portal anytime."}
${inviteLink}${cal ? `\n\nAdd to Google Calendar: ${cal.google}\nAdd to Apple/iCal: ${cal.ics}` : ""}

Questions? Reply to this email or contact info@bccacademy.io.

—
${emailBrandFor(org).orgName} ${emailBrandFor(org).blurb} More at ${emailBrandFor(org).siteUrl}`,
    html: inviteShell(
      programName,
      `    <p style="margin:0 0 6px;font-size:11px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#16a34a;">✓ You're registered</p>
    <p style="margin:0 0 6px;font-size:22px;font-weight:700;color:#1a1a1a;">${esc(eventName)}</p>
    ${when ? `<p style="margin:0 0 20px;font-size:14px;color:#666;">${esc(when)}</p>` : ""}
    <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#444;">Hey${firstName ? ` ${esc(firstName)}` : ""}, your spot is saved. ${returning ? "Log in below to get to your course and session details, and save this email: you can use this link to get back into the portal anytime." : "<strong>Before you can attend any sessions, you need to log in and set up your account.</strong> Click below to get started, and save this email: you can use this link to get back into the portal anytime."}</p>
    ${ctaButton(inviteLink, "Log In →")}
    ${calRow}
    <p style="margin:0;font-size:12px;color:#999;line-height:1.5;">Questions? Reply here or email <a href="mailto:info@bccacademy.io" style="color:#1a1a1a;">info@bccacademy.io</a>.</p>`,
      org,
    ),
  });
  if (error) {
    console.error("[email] sendEventConfirmationEmail failed:", JSON.stringify(error));
    throw new Error("Failed to send event confirmation email");
  }
}

export type SessionReminderKind = "1w" | "3d" | "24h" | "1h";

const REMINDER_COPY: Record<SessionReminderKind, { subject: string; lead: string }> = {
  "1w": { subject: "One week to go", lead: "is one week away." },
  "3d": { subject: "3 days to go", lead: "is 3 days away." },
  "24h": { subject: "Tomorrow", lead: "is tomorrow." },
  "1h": { subject: "Starting in 1 hour", lead: "starts in about an hour." },
};

/**
 * Scheduled reminder for a landing-page signup (one week, 24 hours, 1 hour
 * before the session). `loggedIn` false swaps in the "log in and set up your
 * account first" line: not logging in is why people miss sessions.
 */
export async function sendSessionReminderEmail({
  to,
  org,
  firstName,
  programName,
  eventName,
  kind,
  loggedIn,
  eventStartUtc,
  eventEndUtc,
  eventTimezone,
  inviteLink,
  origin,
}: {
  to: string;
  /** Owning organization (programs.org); picks the footer and from-name. Defaults to BCC. */
  org?: Org | null;
  firstName: string;
  programName: string;
  eventName: string;
  kind: SessionReminderKind;
  loggedIn: boolean;
  eventStartUtc: string;
  eventEndUtc: string | null;
  eventTimezone: string | null;
  inviteLink: string;
  origin: string;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set, skipping session reminder");
    return;
  }
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const copy = REMINDER_COPY[kind];
  const when = formatEventWhen(eventStartUtc, eventTimezone);
  const cal = eventCalendarLinks({
    origin,
    title: eventName,
    startUtc: eventStartUtc,
    endUtc: eventEndUtc,
    details: `Your spot for ${eventName}. Log in: ${inviteLink}`,
    location: inviteLink,
  });
  const calRow = cal
    ? `<p style="margin:0 0 8px;font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#999;">Add to your calendar</p>
    <div style="margin:0 0 28px;">
      <a href="${cal.google}" style="display:inline-block;margin:0 8px 8px 0;padding:9px 16px;border:1px solid #e0e0e0;border-radius:8px;color:#1a1a1a;text-decoration:none;font-weight:600;font-size:13px;">Google Calendar</a>
      <a href="${cal.ics}" style="display:inline-block;margin:0 8px 8px 0;padding:9px 16px;border:1px solid #e0e0e0;border-radius:8px;color:#1a1a1a;text-decoration:none;font-weight:600;font-size:13px;">Apple / iCal</a>
    </div>`
    : "";
  const hi = `Hey${firstName ? ` ${firstName}` : ""}`;
  const action = loggedIn
    ? "You're all set. Log in below when it's time."
    : "Before you can attend, you need to log in and set up your account. It only takes a minute, so do it now.";

  const { error } = await resend.emails.send({
    from: fromAddressFor(FROM_ADDRESS, org),
    to,
    subject: `${copy.subject}: ${eventName}`,
    text: `${hi}, ${eventName} ${copy.lead}${when ? `\n\nWhen: ${when}` : ""}

${action}
${inviteLink}${cal ? `\n\nAdd to Google Calendar: ${cal.google}\nAdd to Apple/iCal: ${cal.ics}` : ""}

Questions? Reply to this email or contact info@bccacademy.io.`,
    html: inviteShell(
      programName,
      `    <p style="margin:0 0 6px;font-size:22px;font-weight:700;color:#1a1a1a;">${esc(eventName)}</p>
    ${when ? `<p style="margin:0 0 20px;font-size:14px;color:#666;">${esc(when)}</p>` : ""}
    <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#444;">${esc(hi)}, this session ${copy.lead} ${esc(action)}</p>
    ${ctaButton(inviteLink, "Log In →")}
    ${calRow}
    <p style="margin:0;font-size:12px;color:#999;line-height:1.5;">Questions? Reply here or email <a href="mailto:info@bccacademy.io" style="color:#1a1a1a;">info@bccacademy.io</a>.</p>`,
      org,
    ),
  });
  if (error) {
    console.error("[email] sendSessionReminderEmail failed:", JSON.stringify(error));
    throw new Error("Failed to send session reminder email");
  }
}

/**
 * Event registration confirmation (events / event_attendees, not Eventbrite).
 * One email to the parent/guardian listing every attendee with their ticket
 * code and their own cancel link, plus calendar links. No portal, no login.
 */
/** Sign-in button and typeable code, appended to an event email so one email confirms the spot and signs the person in. */
export type EventSignIn = { url: string; code: string | null };

function eventSignInHtml(signIn: EventSignIn | undefined): string {
  if (!signIn) return "";
  return `<div style="margin:28px 0 0;padding:20px;border:1px solid #1a1a1a;">
      <p style="margin:0 0 12px;font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#555;">Your registration</p>
      <a href="${signIn.url}" style="display:inline-block;padding:12px 22px;background:#1D59FF;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;">View my registration</a>
      ${signIn.code ? `<p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:#555;">Or enter this code on the sign-in page: <strong style="font-family:ui-monospace,Menlo,monospace;letter-spacing:0.12em;color:#1a1a1a;">${escapeHtml(signIn.code)}</strong></p>` : ""}
      <p style="margin:12px 0 0;font-size:12px;line-height:1.5;color:#888;">The button and code work once and expire in an hour. If you did not register, ignore this email and nothing happens.</p>
    </div>`;
}

function eventSignInText(signIn: EventSignIn | undefined): string {
  if (!signIn) return "";
  return `\nView my registration: ${signIn.url}${signIn.code ? `\nOr enter this code on the sign-in page: ${signIn.code}` : ""}\nThe link and code work once and expire in an hour. If you did not register, ignore this email.\n`;
}

export async function sendEventRegistrationEmail({
  to,
  org,
  parentFirstName,
  programName,
  eventTitle,
  eventStartUtc,
  eventEndUtc,
  eventTimezone,
  location,
  joinUrl,
  attendees,
  origin,
  dateTbc,
  signIn,
}: {
  to: string;
  /** Owning organization (programs.org); picks the footer and from-name. Defaults to BCC. */
  org?: Org | null;
  parentFirstName: string;
  programName: string;
  eventTitle: string;
  eventStartUtc: string;
  eventEndUtc: string | null;
  eventTimezone: string;
  location: string | null;
  joinUrl: string | null;
  attendees: { name: string; ticketCode: string; cancelUrl: string }[];
  origin: string;
  /** Date not set yet: say "Date to be announced" and skip the calendar links. */
  dateTbc?: boolean;
  signIn?: EventSignIn;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set, skipping event registration email");
    return;
  }
  const esc = escapeHtml;
  const when = dateTbc ? "Date to be announced" : formatEventWhen(eventStartUtc, eventTimezone);
  const where = joinUrl ?? location;
  const cal = dateTbc ? null : eventCalendarLinks({
    origin,
    title: eventTitle,
    startUtc: eventStartUtc,
    endUtc: eventEndUtc,
    details: `${eventTitle} (${programName}). Attendees: ${attendees.map((a) => a.name).join(", ")}`,
    ...(where ? { location: where } : {}),
  });

  const attendeeRows = attendees
    .map(
      (a) => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #ededed;font-size:14px;color:#1a1a1a;font-weight:600;">${esc(a.name)}</td>
        <td style="padding:10px 0;border-bottom:1px solid #ededed;font-size:12px;color:#555;font-family:ui-monospace,Menlo,monospace;letter-spacing:0.08em;">${esc(a.ticketCode)}</td>
        <td style="padding:10px 0;border-bottom:1px solid #ededed;text-align:right;"><a href="${a.cancelUrl}" style="font-size:12px;color:#555;text-decoration:underline;">Cancel ticket</a></td>
      </tr>`,
    )
    .join("");

  const calRow = cal
    ? `<div style="margin:0 0 28px;">
      <a href="${cal.google}" style="display:inline-block;margin:0 8px 8px 0;padding:9px 16px;border:1px solid #e0e0e0;border-radius:8px;color:#1a1a1a;text-decoration:none;font-weight:600;font-size:13px;">Google Calendar</a>
      <a href="${cal.ics}" style="display:inline-block;margin:0 8px 8px 0;padding:9px 16px;border:1px solid #e0e0e0;border-radius:8px;color:#1a1a1a;text-decoration:none;font-weight:600;font-size:13px;">Apple / iCal</a>
    </div>`
    : "";

  const body = `
    <p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#1a1a1a;">Hi ${esc(parentFirstName)},</p>
    <p style="margin:0 0 24px;font-size:16px;line-height:1.5;color:#1a1a1a;">You're registered for <strong>${esc(eventTitle)}</strong>.</p>
    ${when ? `<p style="margin:0 0 6px;font-size:14px;color:#1a1a1a;"><strong>When:</strong> ${esc(when)}</p>` : ""}
    ${location ? `<p style="margin:0 0 6px;font-size:14px;color:#1a1a1a;"><strong>Where:</strong> ${esc(location)}</p>` : ""}
    ${joinUrl ? `<p style="margin:0 0 6px;font-size:14px;color:#1a1a1a;"><strong>Join:</strong> <a href="${esc(joinUrl)}" style="color:#1a1a1a;">${esc(joinUrl)}</a></p>` : ""}
    <p style="margin:24px 0 8px;font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#999;">Attendees</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:0 0 28px;">${attendeeRows}</table>
    ${calRow}
    <p style="margin:0;font-size:13px;line-height:1.5;color:#888;">Need to cancel a spot? Use the cancel link next to that attendee's name. The others keep theirs.</p>${eventSignInHtml(signIn)}`;

  const text = `Hi ${parentFirstName},

You're registered for ${eventTitle}.${when ? `\nWhen: ${when}` : ""}${location ? `\nWhere: ${location}` : ""}${joinUrl ? `\nJoin: ${joinUrl}` : ""}

Attendees:
${attendees.map((a) => `- ${a.name} (ticket ${a.ticketCode}). Cancel: ${a.cancelUrl}`).join("\n")}
${cal ? `\nAdd to Google Calendar: ${cal.google}\nAdd to Apple / iCal: ${cal.ics}\n` : ""}${eventSignInText(signIn)}`;

  const { error } = await resend.emails.send({
    from: fromAddressFor(FROM_ADDRESS, org),
    to,
    subject: `You're registered: ${eventTitle}`,
    text,
    html: inviteShell(programName, body, org),
  });
  if (error) console.error("[email] sendEventRegistrationEmail failed:", JSON.stringify(error));
}

/**
 * Day-before reminder to a family with a seated attendee: when, where or the
 * join link, who is coming, and a cancel link per attendee so a no-show frees
 * the seat for the waitlist instead.
 */
export async function sendEventReminderEmail({
  to,
  org,
  parentFirstName,
  programName,
  eventTitle,
  eventStartUtc,
  eventEndUtc,
  eventTimezone,
  location,
  joinUrl,
  attendees,
}: {
  to: string;
  /** Owning organization (programs.org); picks the footer and from-name. Defaults to BCC. */
  org?: Org | null;
  parentFirstName: string;
  programName: string;
  eventTitle: string;
  eventStartUtc: string;
  eventEndUtc: string | null;
  eventTimezone: string;
  location: string | null;
  joinUrl: string | null;
  attendees: { name: string; cancelUrl: string }[];
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set, skipping event reminder email");
    return;
  }
  const esc = escapeHtml;
  const when = formatEventWhen(eventStartUtc, eventTimezone);
  const cal = eventCalendarLinks({
    origin: PUBLIC_ORIGIN,
    title: eventTitle,
    startUtc: eventStartUtc,
    endUtc: eventEndUtc,
    details: `${eventTitle} (${programName})`,
    ...(joinUrl ?? location ? { location: (joinUrl ?? location) as string } : {}),
  });
  const rows = attendees
    .map(
      (a) => `<tr>
        <td style="padding:8px 0;border-bottom:1px solid #ededed;font-size:14px;color:#1a1a1a;font-weight:600;">${esc(a.name)}</td>
        <td style="padding:8px 0;border-bottom:1px solid #ededed;text-align:right;"><a href="${a.cancelUrl}" style="font-size:12px;color:#555;text-decoration:underline;">Can't make it</a></td>
      </tr>`,
    )
    .join("");
  const body = `
    <p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#1a1a1a;">Hi ${esc(parentFirstName)},</p>
    <p style="margin:0 0 24px;font-size:16px;line-height:1.5;color:#1a1a1a;"><strong>${esc(eventTitle)}</strong> is tomorrow.</p>
    ${when ? `<p style="margin:0 0 6px;font-size:14px;color:#1a1a1a;"><strong>When:</strong> ${esc(when)}</p>` : ""}
    ${location ? `<p style="margin:0 0 6px;font-size:14px;color:#1a1a1a;"><strong>Where:</strong> ${esc(location)}</p>` : ""}
    ${joinUrl ? ctaButton(joinUrl, "Join online") : ""}
    <p style="margin:24px 0 8px;font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#999;">Coming</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:0 0 24px;">${rows}</table>
    ${cal ? `<p style="margin:0 0 20px;font-size:13px;"><a href="${cal.google}" style="color:#1a1a1a;">Google Calendar</a> &nbsp;·&nbsp; <a href="${cal.ics}" style="color:#1a1a1a;">Apple / iCal</a></p>` : ""}
    <p style="margin:0;font-size:13px;line-height:1.5;color:#888;">If someone can't make it, tap their link above so the seat goes to a family on the waitlist.</p>`;
  const text = `Hi ${parentFirstName},

${eventTitle} is tomorrow.${when ? `\nWhen: ${when}` : ""}${location ? `\nWhere: ${location}` : ""}${joinUrl ? `\nJoin: ${joinUrl}` : ""}

Coming:
${attendees.map((a) => `- ${a.name}. Can't make it: ${a.cancelUrl}`).join("\n")}`;
  const { error } = await resend.emails.send({
    from: fromAddressFor(FROM_ADDRESS, org),
    to,
    subject: `Tomorrow: ${eventTitle}`,
    text,
    html: inviteShell(programName, body, org),
  });
  if (error) console.error("[email] sendEventReminderEmail failed:", JSON.stringify(error));
}

/** Post-event survey invite: one link per family, no login. */
export async function sendEventSurveyEmail({
  to,
  org,
  parentFirstName,
  programName,
  eventTitle,
  surveyUrl,
}: {
  to: string;
  /** Owning organization (programs.org); picks the footer and from-name. Defaults to BCC. */
  org?: Org | null;
  parentFirstName: string;
  programName: string;
  eventTitle: string;
  surveyUrl: string;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set, skipping event survey email");
    return;
  }
  const esc = escapeHtml;
  const body = `
    <p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#1a1a1a;">Hi ${esc(parentFirstName)},</p>
    <p style="margin:0 0 24px;font-size:16px;line-height:1.5;color:#1a1a1a;">Thanks for joining us at <strong>${esc(eventTitle)}</strong>. Four quick questions, about a minute, help us plan the next one.</p>
    ${ctaButton(surveyUrl, "Share feedback")}
    <p style="margin:0;font-size:13px;line-height:1.5;color:#888;">One response per family. You can come back and change your answers with the same link.</p>`;
  const text = `Hi ${parentFirstName},

Thanks for joining us at ${eventTitle}. Four quick questions help us plan the next one:
${surveyUrl}`;
  const { error } = await resend.emails.send({
    from: fromAddressFor(FROM_ADDRESS, org),
    to,
    subject: `How was ${eventTitle}?`,
    text,
    html: inviteShell(programName, body, org),
  });
  if (error) console.error("[email] sendEventSurveyEmail failed:", JSON.stringify(error));
}

/**
 * Waitlist confirmation: the event was full, so the family's attendees are
 * queued. Promotion sends sendEventSeatOfferEmail when a seat opens.
 */
export async function sendEventWaitlistEmail({
  to,
  org,
  parentFirstName,
  programName,
  eventTitle,
  eventStartUtc,
  eventTimezone,
  attendees,
  dateTbc,
  signIn,
}: {
  to: string;
  /** Owning organization (programs.org); picks the footer and from-name. Defaults to BCC. */
  org?: Org | null;
  parentFirstName: string;
  programName: string;
  eventTitle: string;
  eventStartUtc: string;
  eventTimezone: string;
  attendees: { name: string; cancelUrl: string }[];
  dateTbc?: boolean;
  signIn?: EventSignIn;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set, skipping waitlist email");
    return;
  }
  const esc = escapeHtml;
  const when = dateTbc ? "Date to be announced" : formatEventWhen(eventStartUtc, eventTimezone);
  const rows = attendees
    .map(
      (a) => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #ededed;font-size:14px;color:#1a1a1a;font-weight:600;">${esc(a.name)}</td>
        <td style="padding:10px 0;border-bottom:1px solid #ededed;text-align:right;"><a href="${a.cancelUrl}" style="font-size:12px;color:#555;text-decoration:underline;">Leave waitlist</a></td>
      </tr>`,
    )
    .join("");
  const body = `
    <p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#1a1a1a;">Hi ${esc(parentFirstName)},</p>
    <p style="margin:0 0 24px;font-size:16px;line-height:1.5;color:#1a1a1a;"><strong>${esc(eventTitle)}</strong>${when ? ` (${esc(when)})` : ""} is full, so you're on the waitlist. If a spot opens, we'll email you a link to confirm it.</p>
    <p style="margin:0 0 8px;font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#999;">On the waitlist</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:0 0 28px;">${rows}</table>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#888;">Plans changed? Use the link next to a name to leave the waitlist.</p>${eventSignInHtml(signIn)}`;
  const text = `Hi ${parentFirstName},

${eventTitle}${when ? ` (${when})` : ""} is full, so you're on the waitlist. If a spot opens, we'll email you a link to confirm it.

On the waitlist:
${attendees.map((a) => `- ${a.name}. Leave waitlist: ${a.cancelUrl}`).join("\n")}${eventSignInText(signIn)}`;
  const { error } = await resend.emails.send({
    from: fromAddressFor(FROM_ADDRESS, org),
    to,
    subject: `You're on the waitlist: ${eventTitle}`,
    text,
    html: inviteShell(programName, body, org),
  });
  if (error) console.error("[email] sendEventWaitlistEmail failed:", JSON.stringify(error));
}

/**
 * A seat opened up for a waitlisted attendee. One email per family listing
 * the attendees offered, each with their own confirm link, and the deadline.
 */
export async function sendEventSeatOfferEmail({
  to,
  org,
  parentFirstName,
  programName,
  eventTitle,
  eventStartUtc,
  eventTimezone,
  expiresAtUtc,
  attendees,
}: {
  to: string;
  /** Owning organization (programs.org); picks the footer and from-name. Defaults to BCC. */
  org?: Org | null;
  parentFirstName: string;
  programName: string;
  eventTitle: string;
  eventStartUtc: string;
  eventTimezone: string;
  expiresAtUtc: string;
  attendees: { name: string; confirmUrl: string }[];
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set, skipping seat offer email");
    return;
  }
  const esc = escapeHtml;
  const when = formatEventWhen(eventStartUtc, eventTimezone);
  const deadline = formatEventWhen(expiresAtUtc, eventTimezone);
  const rows = attendees
    .map(
      (a) => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #ededed;font-size:14px;color:#1a1a1a;font-weight:600;">${esc(a.name)}</td>
        <td style="padding:10px 0;border-bottom:1px solid #ededed;text-align:right;"><a href="${a.confirmUrl}" style="display:inline-block;padding:8px 16px;background:#1a1a1a;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:13px;">Confirm seat</a></td>
      </tr>`,
    )
    .join("");
  const body = `
    <p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#1a1a1a;">Hi ${esc(parentFirstName)},</p>
    <p style="margin:0 0 24px;font-size:16px;line-height:1.5;color:#1a1a1a;">A spot opened up at <strong>${esc(eventTitle)}</strong>${when ? ` (${esc(when)})` : ""}. Confirm by <strong>${esc(deadline ?? "the deadline")}</strong> to keep it; after that it goes to the next family on the waitlist.</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:0 0 28px;">${rows}</table>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#888;">Can't make it? Do nothing and the seat is released automatically.</p>`;
  const text = `Hi ${parentFirstName},

A spot opened up at ${eventTitle}${when ? ` (${when})` : ""}. Confirm by ${deadline ?? "the deadline"} to keep it.

${attendees.map((a) => `- ${a.name}: ${a.confirmUrl}`).join("\n")}

Can't make it? Do nothing and the seat is released automatically.`;
  const { error } = await resend.emails.send({
    from: fromAddressFor(FROM_ADDRESS, org),
    to,
    subject: `A spot opened up: ${eventTitle}`,
    text,
    html: inviteShell(programName, body, org),
  });
  if (error) console.error("[email] sendEventSeatOfferEmail failed:", JSON.stringify(error));
}

/** Confirmation email for the public-survey withdrawal flow.
 *  The action that triggers this always returns success regardless of
 *  whether the address has any data on file, so this email also doubles
 *  as the only enumeration signal — keep the wording neutral. */
export async function sendWithdrawConfirmEmail(params: {
  to: string;
  confirmUrl: string;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping withdraw confirmation email");
    return;
  }
  const { to, confirmUrl } = params;
  await resend.emails.send({
    from: FROM_ADDRESS,
    to,
    subject: "Confirm survey response deletion",
    html: `
      <div style="font-family:-apple-system,system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1a">
        <p style="font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:#1D59FF;margin:0 0 12px">Beyond Code Collective</p>
        <h1 style="font-size:22px;font-weight:700;margin:0 0 12px">Confirm deletion</h1>
        <p style="font-size:14px;line-height:1.55;color:#374151;margin:0 0 16px">
          Someone requested to remove every public survey response tied to this email
          address. If that was you, click the button below within the next hour to
          complete the deletion. Otherwise, ignore this email — nothing will change.
        </p>
        <p style="margin:24px 0">
          <a href="${confirmUrl}" style="display:inline-block;padding:12px 20px;background:#1a1a1a;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px">Delete my responses</a>
        </p>
        <p style="font-size:12px;color:#6b7280;margin:24px 0 0">
          This link expires in 1 hour. Need help? Reply to
          <a href="mailto:privacy@bccacademy.io" style="color:#1a1a1a">privacy@bccacademy.io</a>.
        </p>
      </div>
    `,
  });
}

type WelcomeEmailParams = {
  to: string;
  firstName: string;
  program: ProgramConfig;
  enrolledTracks: TrackConfig[];
  /** Durable one-click sign-in link (e.g. /invite/<token>). */
  signInUrl: string;
  /** Owning organization (programs.org); picks the from-name. Defaults to BCC. */
  org?: Org | null;
};

export async function sendWelcomeEmail({
  org,
  to,
  firstName,
  program,
  enrolledTracks,
  signInUrl,
}: WelcomeEmailParams): Promise<void> {
  // Backfill the newsletter subscriber's name now that onboarding has captured
  // it (signup subscribed them with a blank name). Idempotent + program-gated.
  // Awaited: this helper already runs post-response (inside after()); a
  // `void` here was dropped with the lambda the same way as attendance was.
  await enqueueContactSync({ email: to, firstName, programSlug: program.slug });

  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping welcome email");
    return;
  }

  const trackListHtml = enrolledTracks
    .map(
      (t) =>
        `<tr>
          <td style="padding:8px 12px;font-size:14px;color:#1a1a1a;border-bottom:1px solid #f0f0f0;">
            <strong>${t.name}</strong><br/>
            <span style="color:#666;font-size:13px;">
              ${t.type === "single-event" ? `Single event · ${t.sessionTimes[0] ?? ""}` : `${t.totalWeeks} weeks · ${t.sessionTimes.join(" & ")}`}
              · with ${t.instructor}
            </span>
          </td>
        </tr>`
    )
    .join("");

  const hasTutor = isTutorAvailable(program);

  const skin = hostSkinFor(org, signInUrl);
  if (skin) {
    const trackLines = enrolledTracks
      .map((t) => `<li style="margin:0 0 6px;"><strong>${t.name}</strong></li>`)
      .join("");
    const { error: bccErr } = await resend.emails.send({
      from: `${skin.fromName} <${fromAddressFor(FROM_ADDRESS, org).match(/<([^>]+)>/)?.[1] ?? FROM_ADDRESS}>`,
      to,
      subject: `Welcome to ${program.name}`,
      text: `Welcome${firstName ? `, ${firstName}` : ""}.

You're enrolled in:
${enrolledTracks.map((t) => `- ${t.name}`).join("\n")}

Open your account, no password needed:

${signInUrl}

Questions? Write to ${skin.supportEmail}.`,
      html: bccHostShell(
        skin,
        `    <p style="margin:0 0 8px;font-size:22px;font-weight:700;color:#1a1a1a;">Welcome${firstName ? `, ${firstName}` : ""}.</p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#444;">You're enrolled in ${program.name}.</p>
    ${enrolledTracks.length > 0 ? `<ul style="margin:0 0 24px;padding-left:20px;font-size:15px;line-height:1.5;color:#1a1a1a;">${trackLines}</ul>` : ""}
    ${bccCta(skin, signInUrl, "Open my account")}
    <p style="margin:0;font-size:13px;color:#555;line-height:1.5;">Questions? Write to <a href="mailto:${skin.supportEmail}" style="color:${skin.cobalt};">${skin.supportEmail}</a>.</p>`,
      ),
    });
    if (bccErr) console.error("[email] welcome send failed:", bccErr);
    return;
  }

  const html = `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body style="margin:0;padding:0;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f7;padding:40px 20px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;">

        <!-- Header -->
        <tr>
          <td style="background:#1a1a1a;padding:32px 24px;text-align:center;">
            <p style="margin:0;font-size:22px;font-weight:700;letter-spacing:-0.02em;text-transform:uppercase;color:#ffffff;">${program.name}</p>
            <p style="margin:10px 0 0;font-size:14px;color:rgba(255,255,255,0.7);">
              ${program.tagline}
            </p>
          </td>
        </tr>

        <!-- Body -->
        <tr>
          <td style="padding:28px 24px;">
            <p style="margin:0 0 16px;font-size:15px;color:#1a1a1a;line-height:1.5;">
              Hey${firstName ? ` ${firstName}` : ""},
            </p>
            <p style="margin:0 0 20px;font-size:15px;color:#1a1a1a;line-height:1.5;">
              You're all set. Here's what you're signed up for:
            </p>

            ${
              enrolledTracks.length > 0
                ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fafafa;border-radius:10px;margin-bottom:20px;overflow:hidden;">
                    ${trackListHtml}
                  </table>`
                : ""
            }

            <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 20px;">
              <tr>
                <td style="background:#1a1a1a;border-radius:10px;text-align:center;">
                  <a href="${signInUrl}" style="display:inline-block;padding:12px 32px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">
                    Go to Your Portal
                  </a>
                </td>
              </tr>
            </table>

            ${
              hasTutor
                ? `<p style="margin:0 0 16px;font-size:14px;color:#666;line-height:1.5;">
                    <strong>AI Tutor:</strong> You have a built-in AI study buddy available 24/7. Find it in your dashboard — it knows your curriculum and can help you work through concepts.
                  </p>`
                : ""
            }

            <p style="margin:0;font-size:14px;color:#666;line-height:1.5;">
              If you have questions, reach out to your instructor or reply to this email.
            </p>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="padding:16px 24px 24px;border-top:1px solid #f0f0f0;">
            <p style="margin:0;font-size:12px;color:#999;text-align:center;">
              ${program.organization} · ${program.name}
            </p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`.trim();

  const { error } = await resend.emails.send({
    from: fromAddressFor(FROM_ADDRESS, org),
    to,
    subject: `Welcome to ${program.name}`,
    text: `Welcome to ${program.name}${firstName ? `, ${firstName}` : ""}!

You're enrolled in:
${enrolledTracks.map((t) => `- ${t.name}`).join("\n")}

Open your dashboard — no password needed:

${signInUrl}

Questions? Reply to this email.`,
    html,
  });

  if (error) {
    console.error("[email] welcome send failed:", error);
  }
}

/** Notification email — a new announcement was posted to a track the student
 *  is enrolled in. Gated upstream by notification_preferences.announcements. */
export async function sendAnnouncementEmail({
  to,
  org,
  programName,
  trackName,
  message,
  portalUrl,
}: {
  to: string;
  /** Owning organization (programs.org); picks the footer and from-name. Defaults to BCC. */
  org?: Org | null;
  programName: string;
  trackName: string;
  message: string;
  portalUrl: string;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping announcement email");
    return;
  }
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const { error } = await resend.emails.send({
    from: fromAddressFor(FROM_ADDRESS, org),
    to,
    subject: `New announcement · ${trackName}`,
    text: `New announcement in ${trackName}:\n\n${message}\n\nOpen your portal: ${portalUrl}`,
    html: inviteShell(
      programName,
      `    <p style="margin:0 0 6px;font-size:11px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#999;">${esc(trackName)}</p>
    <p style="margin:0 0 16px;font-size:20px;font-weight:700;color:#1a1a1a;">New announcement</p>
    <p style="margin:0 0 28px;font-size:15px;line-height:1.6;color:#444;white-space:pre-line;">${esc(message)}</p>
    ${ctaButton(portalUrl, "Open my portal →")}
    <p style="margin:0;font-size:12px;color:#999;line-height:1.5;">You're getting this because announcements are on in your notification settings. Turn them off any time in your portal under Settings.</p>`,
      org,
    ),
  });
  if (error) {
    console.error("[email] sendAnnouncementEmail failed:", JSON.stringify(error));
    throw new Error("Failed to send announcement email");
  }
}

/** Notification email — an instructor left feedback on the student's work.
 *  Gated upstream by notification_preferences.feedback. */
export async function sendFeedbackEmail({
  to,
  org,
  programName,
  trackName,
  weekNumber,
  portalUrl,
}: {
  to: string;
  /** Owning organization (programs.org); picks the footer and from-name. Defaults to BCC. */
  org?: Org | null;
  programName: string;
  trackName: string;
  weekNumber: number;
  portalUrl: string;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping feedback email");
    return;
  }
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const { error } = await resend.emails.send({
    from: fromAddressFor(FROM_ADDRESS, org),
    to,
    subject: `Your instructor left feedback · ${trackName} · Week ${weekNumber}`,
    text: `Your instructor left feedback on your Week ${weekNumber} work in ${trackName}.\n\nRead it in your portal: ${portalUrl}`,
    html: inviteShell(
      programName,
      `    <p style="margin:0 0 6px;font-size:11px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#999;">${esc(trackName)} · Week ${weekNumber}</p>
    <p style="margin:0 0 16px;font-size:20px;font-weight:700;color:#1a1a1a;">You've got new feedback</p>
    <p style="margin:0 0 28px;font-size:15px;line-height:1.6;color:#444;">Your instructor reviewed your work and left a note. Open your portal to read it.</p>
    ${ctaButton(portalUrl, "Read feedback →")}
    <p style="margin:0;font-size:12px;color:#999;line-height:1.5;">You're getting this because feedback alerts are on in your notification settings. Turn them off any time in your portal under Settings.</p>`,
      org,
    ),
  });
  if (error) {
    console.error("[email] sendFeedbackEmail failed:", JSON.stringify(error));
    throw new Error("Failed to send feedback email");
  }
}

/**
 * "We got your application" receipt for a public application form. Applicants
 * previously got only an on-screen confirmation — nothing in their inbox, so no
 * paper trail, no way to spot a typo'd address, and nothing to reply to.
 *
 * Deliberately makes no promise beyond "we'll be in touch by email": decisions
 * and timelines are the team's to communicate, not this receipt's.
 *
 * Never throws. The application is already saved by the time this runs, and a
 * mail failure must never surface as a failed submission.
 */
export async function sendApplicationConfirmationEmail({
  to,
  org,
  firstName,
  programName,
  applicationName,
}: {
  to: string;
  /** Owning organization (programs.org); picks the footer and from-name. Defaults to BCC. */
  org?: Org | null;
  firstName?: string;
  /** Brand shown in the header bar, e.g. "Catalyst". */
  programName: string;
  /** What they applied to, e.g. "Home for the Summer". */
  applicationName: string;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping application confirmation");
    return;
  }
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const hello = firstName ? ` ${esc(firstName)}` : "";

  try {
    const { error } = await resend.emails.send({
      from: fromAddressFor(FROM_ADDRESS, org),
      to,
      replyTo: "info@bccacademy.io",
      subject: `We received your ${applicationName} application`,
      text: `Thanks for applying to ${applicationName}.

We've received your application and our team is reviewing it. We'll get back to you at this email address soon with next steps.

Nothing to do for now — just keep an eye on your inbox.

Questions? Reply to this email or contact info@bccacademy.io.`,
      html: inviteShell(
        programName,
        `    <p style="margin:0 0 6px;font-size:11px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#16a34a;">✓ Application received</p>
    <p style="margin:0 0 20px;font-size:22px;font-weight:700;color:#1a1a1a;">${esc(applicationName)}</p>
    <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#444;">Thanks for applying${hello}. We've got your application and our team is reviewing it. We'll get back to you at this email address soon with next steps.</p>
    <p style="margin:0 0 28px;font-size:15px;line-height:1.6;color:#444;">Nothing to do for now — just keep an eye on your inbox.</p>
    <p style="margin:0;font-size:12px;color:#999;line-height:1.5;">Questions? Reply here or email <a href="mailto:info@bccacademy.io" style="color:#1a1a1a;">info@bccacademy.io</a>.</p>`,
      org,
      ),
    });
    if (error) {
      console.error("[email] sendApplicationConfirmationEmail failed:", JSON.stringify(error));
    }
  } catch (err) {
    console.error("[email] sendApplicationConfirmationEmail threw:", err);
  }
}

/**
 * Internal heads-up when someone fills the homepage "Learn More" form. Goes to
 * SIGNUP_NOTIFY_EMAIL (default info@bccacademy.io); reply-to is the signup's own
 * address so the team can respond directly. Self-contained try/catch — a failed
 * notification must never break the visitor's signup.
 */
export async function sendSignupNotification(input: {
  name: string;
  email: string;
  programName: string;
  source?: string;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping signup notification");
    return;
  }
  const to = process.env.SIGNUP_NOTIFY_EMAIL ?? "info@bccacademy.io";
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  try {
    await resend.emails.send({
      from: FROM_ADDRESS,
      to,
      replyTo: input.email,
      subject: `New ${input.programName} sign-up: ${input.name || input.email}`,
      html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;">
  <p style="margin:0 0 12px;font-weight:700;">New &ldquo;Learn More&rdquo; sign-up</p>
  <p style="margin:0 0 4px;"><strong>Name:</strong> ${esc(input.name) || "—"}</p>
  <p style="margin:0 0 4px;"><strong>Email:</strong> ${esc(input.email)}</p>
  <p style="margin:0 0 4px;"><strong>Source:</strong> ${esc(input.source ?? "homepage")}</p>
  <p style="margin:12px 0 0;font-size:12px;color:#999;">Saved to public_survey_responses (${esc(input.programName)}). Reply to this email to reach them directly.</p>
</div>`,
    });
  } catch (e) {
    console.error(
      "[email] sendSignupNotification failed:",
      e instanceof Error ? e.message : String(e),
    );
  }
}

/**
 * Internal heads-up when someone submits a public application. Without it the
 * only way to know an application arrived is to open admin → Insights, so a
 * promo push looks identical to a dead one until someone remembers to check.
 *
 * Goes to APPLICATION_NOTIFY_EMAIL (default jihan.johnston@wearebcc.org) with
 * reply-to set to the applicant, so a reply reaches them directly. Carries only
 * the fields needed to triage — the full application lives in the portal.
 * Self-contained try/catch: a failed notification must never affect the
 * applicant's submission.
 */
export async function sendApplicationNotification(input: {
  name: string;
  email: string;
  /** What they applied to, e.g. "Home for the Summer". */
  applicationName: string;
  /** Short triage lines, e.g. { University: "Mercer", "Available for all sessions": "Yes" }. */
  details?: Record<string, string | undefined>;
  /** Override recipient for programs with their own owner (default APPLICATION_NOTIFY_EMAIL). */
  to?: string;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping application notification");
    return;
  }
  const to = input.to ?? process.env.APPLICATION_NOTIFY_EMAIL ?? "jihan.johnston@wearebcc.org";
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const rows = Object.entries(input.details ?? {})
    .filter(([, v]) => v)
    .map(
      ([k, v]) =>
        `  <p style="margin:0 0 4px;"><strong>${esc(k)}:</strong> ${esc(String(v))}</p>`,
    )
    .join("\n");

  try {
    await resend.emails.send({
      from: FROM_ADDRESS,
      to,
      replyTo: input.email,
      subject: `New ${input.applicationName} application: ${input.name || input.email}`,
      html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;">
  <p style="margin:0 0 12px;font-weight:700;">New ${esc(input.applicationName)} application</p>
  <p style="margin:0 0 4px;"><strong>Name:</strong> ${esc(input.name) || "—"}</p>
  <p style="margin:0 0 4px;"><strong>Email:</strong> ${esc(input.email)}</p>
${rows}
  <p style="margin:12px 0 0;font-size:12px;color:#999;">Full application: bccacademy.io/dashboard/admin?tab=insights → ${esc(input.applicationName)}. Reply to this email to reach the applicant directly.</p>
</div>`,
    });
  } catch (e) {
    console.error(
      "[email] sendApplicationNotification failed:",
      e instanceof Error ? e.message : String(e),
    );
  }
}

/**
 * Internal heads-up when a staff-domain email signs in for the first time and
 * gets an auto-created account. Staff auto-creation is a feature (Lunch &
 * Learn access), but it's also how instructor accounts silently duplicate when
 * someone's real account lives under a personal email (Kobie, 2026-07-14).
 * This makes the event loud so a mix-up is caught the same day. Goes to
 * SIGNUP_NOTIFY_EMAIL; self-contained try/catch like sendSignupNotification.
 */
export async function sendStaffAccountNotification(input: {
  email: string;
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping staff account notification");
    return;
  }
  const to = process.env.SIGNUP_NOTIFY_EMAIL ?? "info@bccacademy.io";
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  try {
    await resend.emails.send({
      from: FROM_ADDRESS,
      to,
      replyTo: input.email,
      subject: `New staff account auto-created: ${input.email}`,
      html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;">
  <p style="margin:0 0 12px;font-weight:700;">A staff email just signed in with no existing account</p>
  <p style="margin:0 0 4px;"><strong>Email:</strong> ${esc(input.email)}</p>
  <p style="margin:0 0 12px;">A new student-role account was created automatically (staff Lunch &amp; Learn access). If this person already has an account under another email — for example an instructor set up on a personal address — merge or fix it in People before it causes confusion.</p>
  <p style="margin:12px 0 0;font-size:12px;color:#999;">They were shown the staff-welcome screen explaining this is a fresh account.</p>
</div>`,
    });
  } catch (e) {
    console.error(
      "[email] sendStaffAccountNotification failed:",
      e instanceof Error ? e.message : String(e),
    );
  }
}

/**
 * The Sentinel's daily brief. One email per nightly run: a plain-language
 * summary up top (AI-written when the model is reachable, deterministic
 * otherwise), findings grouped by severity below. Goes to
 * SENTINEL_NOTIFY_EMAIL (default fonz.morris@wearebgc.org). Self-contained
 * try/catch — a failed email must never fail the cron run.
 */
export async function sendSentinelReportEmail(input: {
  brief: string;
  findings: {
    check: string;
    severity: string;
    message: string;
    rows: { label: string }[];
  }[];
}): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping sentinel report");
    return;
  }
  const to = process.env.SENTINEL_NOTIFY_EMAIL ?? "fonz.morris@wearebgc.org";
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const date = new Date().toISOString().slice(0, 10);
  const n = input.findings.length;
  const subject =
    n === 0
      ? `Sentinel ${date}: all clear`
      : `Sentinel ${date}: ${n} finding${n === 1 ? "" : "s"}`;
  const color = (sev: string) =>
    sev === "high" ? "#b42318" : sev === "medium" ? "#b54708" : "#555";
  const sections = input.findings
    .map(
      (f) => `
  <div style="margin:0 0 16px;padding:12px 14px;background:#f5f5f7;border-radius:8px;">
    <p style="margin:0 0 4px;font-size:13px;font-weight:700;color:${color(f.severity)};text-transform:uppercase;">${esc(f.severity)} · ${esc(f.check)}</p>
    <p style="margin:0 0 6px;font-size:14px;line-height:1.5;color:#1a1a1a;">${esc(f.message)}</p>
    ${f.rows.map((r) => `<p style="margin:0;font-size:13px;color:#555;">· ${esc(r.label)}</p>`).join("\n")}
  </div>`,
    )
    .join("\n");
  try {
    await resend.emails.send({
      from: FROM_ADDRESS,
      to,
      subject,
      html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:600px;margin:0 auto;font-size:15px;line-height:1.6;color:#1a1a1a;">
  <p style="margin:0 0 4px;font-weight:700;">Sentinel daily brief — ${date}</p>
  <p style="margin:0 0 20px;white-space:pre-line;">${esc(input.brief)}</p>
  ${sections}
  <p style="margin:16px 0 0;font-size:12px;color:#999;">Full detail in the admin panel → Platform Health.</p>
</div>`,
    });
  } catch (e) {
    console.error(
      "[email] sendSentinelReportEmail failed:",
      e instanceof Error ? e.message : String(e),
    );
  }
}

/**
 * Daily recap to a lead instructor of the edits their teaching assistants
 * made (see src/lib/ta-changes.ts). Returns false when the send fails or email
 * isn't configured, so the caller can leave those changes for tomorrow's run.
 */
export async function sendTaDigestEmail(input: {
  to: string;
  digest: Digest;
  adminUrl: string;
}): Promise<boolean> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set, skipping TA digest email");
    return false;
  }
  const { digest, adminUrl } = input;
  const total = digest.changeIds.length;
  const courses = digest.courses
    .map(
      (c) => `
    <p style="margin:24px 0 8px;font-size:15px;font-weight:700;color:#000000;">${escapeHtml(c.courseName)}</p>
    <ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.6;color:#000000;">
      ${c.items.map((i) => `<li><strong>${escapeHtml(i.actor_name)}</strong>: ${escapeHtml(i.summary)}</li>`).join("\n      ")}
    </ul>`,
    )
    .join("");
  const first = escapeHtml(digest.recipient.name.split(" ")[0] || "there");
  const body = `
    <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#000000;">Hi ${first},</p>
    <p style="margin:0;font-size:15px;line-height:1.6;color:#000000;">Here's what changed in your courses since the last recap. Take a look and make sure it's what you wanted.</p>
    ${courses}
    <p style="margin:28px 0 0;"><a href="${adminUrl}" style="display:inline-block;background:#2A52FF;color:#ffffff;padding:12px 24px;text-decoration:none;border-radius:8px;font-weight:600;">Review in the admin panel</a></p>`;

  try {
    const { error } = await resend.emails.send({
      from: FROM_ADDRESS,
      to: input.to,
      subject: `Course recap: ${total} change${total === 1 ? "" : "s"} by teaching assistants`,
      text: digestText(digest, adminUrl),
      html: inviteShell("Course recap", body),
    });
    if (error) {
      console.error("[email] sendTaDigestEmail failed:", JSON.stringify(error));
      return false;
    }
    return true;
  } catch (e) {
    console.error("[email] sendTaDigestEmail failed:", e instanceof Error ? e.message : String(e));
    return false;
  }
}

/**
 * Code Along app submission mail to a learner or guardian, in the BCC host look. Copy comes from
 * src/lib/code-along/notify.ts. Never throws: a failed email must not undo a submission or a review.
 */
export async function sendCodeAlongEmail(
  to: string,
  kind: CodeAlongEmailKind,
  input: CodeAlongEmailInput,
): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set, skipping code along email");
    return;
  }
  const copy = codeAlongEmailCopy(kind, input);
  const skin = hostSkinFor("bcc", copy.cta?.href ?? "https://learn.wearebcc.org/");
  if (!skin) return;
  const body = copy.paragraphs
    .map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#444;">${escapeHtml(p)}</p>`)
    .join("\n    ");
  const html = bccHostShell(
    skin,
    `    ${body}
    ${copy.cta ? bccCta(skin, copy.cta.href, escapeHtml(copy.cta.label)) : ""}
    <p style="margin:0;font-size:12px;color:#777;line-height:1.5;">Questions? Reply here or write to <a href="mailto:${skin.supportEmail}" style="color:${skin.cobalt};">${skin.supportEmail}</a>.</p>`,
  );
  const text = `${copy.paragraphs.join("\n\n")}${copy.cta ? `\n\n${copy.cta.label}: ${copy.cta.href}` : ""}\n\nQuestions? Reply here or write to ${skin.supportEmail}.`;
  try {
    const { error } = await resend.emails.send({
      from: `${skin.fromName} <${fromAddressFor(FROM_ADDRESS, "bcc").match(/<([^>]+)>/)?.[1] ?? FROM_ADDRESS}>`,
      to,
      replyTo: skin.supportEmail,
      subject: copy.subject,
      html,
      text,
    });
    if (error) console.error("[email] sendCodeAlongEmail failed:", JSON.stringify(error));
  } catch (e) {
    console.error("[email] sendCodeAlongEmail failed:", e instanceof Error ? e.message : String(e));
  }
}

/** Tells staff a Code Along app arrived. Goes to CODE_ALONG_NOTIFY_EMAIL, else SIGNUP_NOTIFY_EMAIL, else info@bccacademy.io. */
export async function sendCodeAlongStaffNotification(input: { id: string; name: string; appName: string; episode: string; under18: boolean }): Promise<void> {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set, skipping code along staff notification");
    return;
  }
  const to = process.env.CODE_ALONG_NOTIFY_EMAIL ?? process.env.SIGNUP_NOTIFY_EMAIL ?? "info@bccacademy.io";
  const link = `https://learn.wearebcc.org/dashboard/admin/code-along-submissions/${input.id}`;
  try {
    const { error } = await resend.emails.send({
      from: FROM_ADDRESS,
      to,
      subject: `New Code Along app: ${input.appName}`,
      text: `${input.name} sent in ${input.appName} (${input.episode}${input.under18 ? ", under 18" : ""}).\n\nReview it: ${link}`,
      html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;">
  <p style="margin:0 0 12px;font-weight:700;">New Code Along app</p>
  <p style="margin:0 0 4px;"><strong>${escapeHtml(input.appName)}</strong> from ${escapeHtml(input.name)}</p>
  <p style="margin:0 0 12px;color:#555;">${escapeHtml(input.episode)}${input.under18 ? ", under 18" : ""}</p>
  <p style="margin:0;"><a href="${link}">Open the submission</a></p>
</div>`,
    });
    if (error) console.error("[email] sendCodeAlongStaffNotification failed:", JSON.stringify(error));
  } catch (e) {
    console.error("[email] sendCodeAlongStaffNotification failed:", e instanceof Error ? e.message : String(e));
  }
}
