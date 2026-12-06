"use client";

import { useState, useSyncExternalStore } from "react";
import { CourseAgenda, type AgendaRow } from "@/components/course-agenda";
import { TrackCalendar, type CalendarEvent, type CalendarFocus } from "@/components/track-calendar";

/**
 * The one schedule, in the viewer's choice of shape: a month Calendar (see the
 * whole term and the break week at a glance) or a List (every session's topic,
 * always visible). Same dates either way — the toggle just picks how to read
 * them, so nothing is duplicated.
 *
 * ONE bordered object. The heading and the toggle used to float above a
 * calendar that was itself four unbounded bands (legend, month nav, selected
 * day, grid), so the bottom of the page read as loose strips of content with
 * nothing holding them together.
 */
const PHONE = "(max-width: 639px)";
function subscribePhone(cb: () => void) {
  const mq = window.matchMedia(PHONE);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
function getIsPhone() {
  return window.matchMedia(PHONE).matches;
}

export function ScheduleTabs({
  rows,
  events,
  todayISO,
  focus,
  selfPaced = false,
}: {
  /** Self-paced: no calendar, no toggle, the whole week list. Dates on a
   *  self-paced course are not a schedule the learner keeps. */
  selfPaced?: boolean;
  rows: AgendaRow[];
  events: CalendarEvent[];
  todayISO: string;
  /** The session the page is about — the field cell in the grid, the accent
   *  row in the list. */
  focus?: CalendarFocus | null;
}) {
  const focusDate = focus?.date ?? null;
  // Calendar is the default: it opens on the current month, so the first
  // thing on screen is where the cohort actually is. Phones get the list. A seven-column grid at 390px can only show dots, so
  // the calendar there answers "is something on that day" but never "what".
  // Month stays one tap away. The device default only applies until the
  // viewer picks a view themselves.
  const isPhone = useSyncExternalStore(subscribePhone, getIsPhone, () => false);
  const [choice, setChoice] = useState<"calendar" | "list" | null>(null);
  const view = selfPaced ? "list" : (choice ?? (isPhone ? "list" : "calendar"));

  return (
    <section aria-label="Schedule" className="panel overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3">
        <h2 className="text-[15px] font-semibold text-ink">Schedule</h2>
        {!selfPaced && (
        <div className="inline-flex rounded-full bg-paper-tint-soft p-0.5">
          {(["calendar", "list"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setChoice(v)}
              aria-pressed={view === v}
              className={`min-h-[30px] rounded-full px-3.5 text-[12px] font-semibold transition-colors ${
                view === v
                  ? "bg-surface-elevated text-ink shadow-sm"
                  : "text-ink-faint hover:text-ink-soft"
              }`}
            >
              {v === "calendar" ? "Calendar" : "List"}
            </button>
          ))}
        </div>
        )}
      </div>

      <div className="px-4 py-4">
        {view === "calendar" ? (
          <TrackCalendar events={events} todayISO={todayISO} focus={focus} />
        ) : (
          <CourseAgenda
            rows={rows}
            todayISO={todayISO}
            focusDate={focusDate}
            showAll={selfPaced}
            focusNote={[focus?.kicker, focus?.time].filter(Boolean).join(" · ") || null}
          />
        )}
      </div>
    </section>
  );
}
