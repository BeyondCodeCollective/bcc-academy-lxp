import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { EVENT_FORMATS } from "@/lib/events";
import { brandForHeaders, eventsSkinForBrand } from "@/lib/programs/brand";
import { createClient } from "@/lib/supabase/server";
import { EventDetailView } from "@/components/events/detail-view";
import { ageLabel, isCanceledTitle, isPastEvent } from "@/components/events/types";
import { calendarLinks } from "@/components/events/calendar";
import { isRichDescription, sanitizeDescriptionHtml } from "@/lib/rich-description";
import { formatEventWhen } from "@/lib/events";
import { currentProgramIdOrNull, getEventBySlug } from "@/lib/events-server";

// Read-only details for people who are already registered (a roster imported
// by staff): when, where, the agenda, and how check-in works. Registration
// itself lives at /events/<slug>/register.

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const event = await getEventBySlug(slug, await currentProgramIdOrNull());
  return { title: event ? `${event.title} — Details` : "Event" };
}

export default async function EventDetailsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const event = await getEventBySlug(slug, await currentProgramIdOrNull());
  if (!event || event.status === "draft") notFound();

  const inPerson = !event.join_url;

  // BCC host: the same layout as the register page (cover, date and title, register-style sidebar,
  // description), minus the form. Other hosts keep the plain details page below.
  const brand = brandForHeaders(await headers());
  if (brand === "bcc") {
    const starts = new Date(event.starts_at);
    const past = isPastEvent(event.starts_at, event.ends_at);
    const signedIn = Boolean((await (await createClient()).auth.getClaims()).data?.claims?.sub);
    return (
      <EventDetailView
        d={{
          skin: eventsSkinForBrand(brand),
          signedIn,
          orgLabel: event.programName,
          title: event.title,
          coverUrl: event.cover_image_url,
          month: starts.toLocaleDateString("en-US", { month: "short", timeZone: event.timezone }),
          day: starts.toLocaleDateString("en-US", { day: "numeric", timeZone: event.timezone }),
          when: formatEventWhen(event.starts_at, event.ends_at, event.timezone),
          where: event.location ?? (event.join_url ? "Online" : null),
          isVirtual: event.format === "virtual" || (!event.location && Boolean(event.join_url)),
          description: event.description,
          organizer: event.organizer_name,
          categories: event.categories ?? [],
          ageLabel: ageLabel(event.age_min, event.age_max),
          formatLabel: EVENT_FORMATS.find((f) => f.value === event.format)?.label ?? null,
          seat: { kind: "none" },
          maxPerRegistration: event.max_attendees_per_registration,
          canceled: isCanceledTitle(event.title),
          past,
          closed: event.status === "closed",
          calendar: calendarLinks(event),
        }}
      >
        {inPerson && !past ? (
          <div className="rounded-xl bg-white p-5">
            <h2 className="text-sm font-bold">When you arrive</h2>
            <p className="mt-1 text-sm text-ink-soft">
              Scan the QR code at the door and enter the email you registered with. Check-in opens two hours before the start.
            </p>
          </div>
        ) : null}
      </EventDetailView>
    );
  }
  const rich = isRichDescription(event.description ?? "");
  const [agendaHeading, ...agendaLines] = (rich ? "" : event.description ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const hasAgenda = agendaLines.length > 0;

  return (
    <div className="min-h-screen bg-white">
      <div className="mx-auto w-full max-w-xl px-5 py-14">
        <p className="text-xs font-semibold tracking-widest text-primary uppercase">{event.programName}</p>
        <h1 className="mt-2 font-display text-4xl font-black tracking-tight text-ink">{event.title}</h1>

        <dl className="mt-8 divide-y divide-rule border-y border-rule text-sm">
          <div className="flex gap-4 py-4">
            <dt className="w-20 shrink-0 text-ink-soft">When</dt>
            <dd className="font-medium text-ink">{formatEventWhen(event.starts_at, event.ends_at, event.timezone)}</dd>
          </div>
          <div className="flex gap-4 py-4">
            <dt className="w-20 shrink-0 text-ink-soft">Where</dt>
            <dd className="font-medium text-ink">
              {event.location ?? (inPerson ? "Venue and room details coming soon." : "Online")}
            </dd>
          </div>
        </dl>

        {hasAgenda ? (
          <section className="mt-10" aria-labelledby="agenda-heading">
            <h2 id="agenda-heading" className="font-display text-lg font-bold text-ink">
              {agendaHeading}
            </h2>
            <ul className="mt-3 divide-y divide-rule text-sm">
              {agendaLines.map((line) => {
                const m = line.match(/^(\d{1,2}:\d{2}(?:\s?[AaPp][Mm])?)\s+(.*)$/);
                return (
                  <li key={line} className="flex gap-4 py-3">
                    {m ? (
                      <>
                        <span className="w-16 shrink-0 font-mono text-ink-soft">{m[1]}</span>
                        <span className="text-ink">{m[2]}</span>
                      </>
                    ) : (
                      <span className="text-ink">{line}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          event.description &&
          (rich ? (
            <div
              className="mt-10 space-y-3 text-sm text-ink-soft [&_a]:underline [&_li]:mt-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:font-semibold [&_strong]:text-ink [&_ul]:list-disc [&_ul]:pl-5"
              // Sanitized to a fixed tag allowlist; see src/lib/rich-description.ts.
              dangerouslySetInnerHTML={{ __html: sanitizeDescriptionHtml(event.description) }}
            />
          ) : (
            <p className="mt-10 whitespace-pre-line text-sm text-ink-soft">{event.description}</p>
          ))
        )}

        {inPerson && (
          <section className="mt-10 rounded-lg bg-primary/5 p-5" aria-labelledby="checkin-heading">
            <h2 id="checkin-heading" className="text-sm font-bold text-ink">
              When you arrive
            </h2>
            <p className="mt-1 text-sm text-ink-soft">
              Scan the QR code at the door and enter the email you registered with. Check-in opens two hours before the
              start.
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
