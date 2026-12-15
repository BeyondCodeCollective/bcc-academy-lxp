import { descriptionToText } from "@/lib/rich-description";
// "Add to calendar" links built from the event itself: a Google Calendar
// template URL and a data: .ics file. No endpoint, nothing stored.

type CalEvent = {
  slug: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  join_url?: string | null;
};

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\;");

export function calendarLinks(e: CalEvent): { google: string; ics: string } {
  const start = new Date(e.starts_at);
  const end = e.ends_at ? new Date(e.ends_at) : new Date(start.getTime() + 60 * 60 * 1000);
  // The join link is for registrants only; this runs on the public page, so it must never end up in the calendar entry.
  const where = e.location ?? "";
  const details = descriptionToText(e.description).slice(0, 1000);
  const google =
    "https://calendar.google.com/calendar/render?" +
    new URLSearchParams({
      action: "TEMPLATE",
      text: e.title,
      dates: `${stamp(start)}/${stamp(end)}`,
      details,
      location: where,
    }).toString();
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//BCC Academy//Events//EN",
    "BEGIN:VEVENT",
    `UID:${e.slug}@events`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(e.title)}`,
    ...(where ? [`LOCATION:${esc(where)}`] : []),
    ...(details ? [`DESCRIPTION:${esc(details)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  return { google, ics: `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}` };
}
