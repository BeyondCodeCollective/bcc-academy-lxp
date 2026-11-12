import { redirect } from "next/navigation";
import Link from "next/link";
import { resolveCurrentUnit, trackHasStarted, formatCohortDate } from "@/lib/utils";
import { ArrowLeft, Video, CheckCircle } from "lucide-react";
import { isSupabaseConfigured, createServiceClient } from "@/lib/supabase/server";
import { getSessionContent } from "@/app/dashboard/admin/actions";
import { resolveTrackProgram } from "@/lib/programs/server";
import { getTrackBySlug } from "@/lib/programs";
import { DB_TRACK_PREREQUISITES } from "@/lib/programs/field-ready";
import type { TrackGate } from "@/lib/programs/types";
import { hasCompletedTrack } from "@/lib/tracks/completion";
import { getSubmission, getReflection, getFeedback, getWeekProgress, getTrackProgressMap } from "@/app/dashboard/track/actions";
import { isSequentialGated, isDateGated, highestUnlockedWeek } from "@/lib/track-gating";
import { getEnforcedOnboardingChecklist, getOnboardingStatus } from "@/lib/onboarding/checklists";
import { canAccessAdminPanel } from "@/lib/roles";
import { sanitizeRichText } from "@/lib/sanitize-rich-text";
import { SubmissionForm } from "@/components/submission-form";
import { PageHeader } from "@/components/page-header";
import { RecordingCard } from "@/components/recording-card";
import { ExitSurveyForm } from "@/components/exit-survey-form";
import { ExitHoursPopup } from "@/components/exit-hours-popup";
import { getMyExitSurveys } from "@/app/dashboard/track/exit-survey-actions";
import { asksHours } from "@/lib/exit-survey";
import { ReflectionForm } from "@/components/reflection-form";
import { IntakeForm } from "@/components/intake-form";
import { LockedByPrerequisite } from "@/components/locked-by-prerequisite";
import { WeekKeyboardNav } from "@/components/week-keyboard-nav";
import { WeekNavPortal } from "@/components/week-nav-portal";
import { trackUnitDisplay, unitText } from "@/lib/programs/unit-display";
import { getSurveyStatus } from "@/app/dashboard/actions";
import type { WeekConfig } from "@/lib/programs/types";
import { resolveSessionContent } from "@/lib/session-content";
import { ZoomEmbed } from "@/components/zoom-embed";
import { ResourceLink } from "@/components/resource-link";
import { sessionDates, sessionLabel } from "@/lib/session-days";
import { parseZoomLink, isZoomLink } from "@/lib/zoom";
import { getSessionContext } from "@/lib/auth/session";
import { signRecordingUrl } from "@/lib/blob-recordings";
import { InstructorPanel } from "@/components/instructor-panel";
import { SessionStage } from "@/components/session-stage";
import { SessionTabs } from "@/components/session-tabs";
import { takesCourseAsLearner } from "@/lib/auth/learner-first";

/**
 * Sessions that have a built stage (`./live`). Those open into the immersive
 * surface instead of the instructor chat panel — two entry points on one page
 * only makes a learner wonder which one is the real session.
 */
const STAGED_SESSIONS = new Set(["forward-deploy:1"]);

/**
 * A date typed onto the end of a session subtitle, e.g. "Domain 4 · Sep 3".
 * Content authored that way carries a second, frozen copy of the schedule.
 */
const TYPED_TRAILING_DATE =
  /\s*·\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}(?:,?\s*\d{4})?\s*$/i;

export default async function TrackWeekPage({
  params,
}: {
  params: Promise<{ slug: string; week: string }>;
}) {
  const { slug: trackSlug, week: weekStr } = await params;
  const weekNum = parseInt(weekStr, 10);

  const [resolved, gateCtx] = await Promise.all([
    resolveTrackProgram(trackSlug),
    getSessionContext(),
  ]);
  if (!resolved) redirect("/dashboard");
  const { program, track } = resolved;

  const weekContent = track.weeks.find((w) => w.week === weekNum);
  if (!weekContent) redirect("/dashboard");

  // Per-track unit label ("Week" default, "Day" for a bootcamp, …). Extras like
  // a kickoff render by name, so the displayed number can trail the internal one.
  const unit = track.unitLabel || "Week";
  const { display } = trackUnitDisplay(track);
  const unitName = unitText(display, weekNum, unit);

  // Curriculum lock: before launch, non-admins can't open lessons by direct URL
  // either — bounce them to the holding page (countdown). Mirrors the overview's
  // pre-start gate so registration never exposes content early.
  // Staff taking this course (Field Ready staff cohort) see it as a learner.
  const learnerHere =
    canAccessAdminPanel(gateCtx?.student?.role ?? "") &&
    !!gateCtx?.userId &&
    (await takesCourseAsLearner(gateCtx.userId, trackSlug));
  const gateIsAdmin = canAccessAdminPanel(gateCtx?.student?.role ?? "") && !learnerHere;
  // Enrollment gate: only an enrolled learner (or admin) can open this track's
  // lessons by URL — no peeking into a course you didn't join.
  if (!gateIsAdmin && gateCtx?.userId) {
    const { data: enr } = await createServiceClient()
      .from("student_tracks")
      .select("track_slug")
      .eq("student_id", gateCtx.userId)
      .eq("track_slug", trackSlug)
      .maybeSingle();
    if (!enr) redirect("/dashboard");
  }
  // Checklist gate: an unfinished acceptance checklist keeps lessons sealed
  // even by direct URL. The layout's confinement allows same-track paths (so
  // the checklist itself renders), which would otherwise leave week URLs as a
  // way past the track overview's gate once the course has started.
  if (!gateIsAdmin && gateCtx?.userId && getEnforcedOnboardingChecklist(trackSlug)) {
    const status = await getOnboardingStatus(createServiceClient(), gateCtx.userId, trackSlug);
    if (status && !status.allComplete) redirect(`/dashboard/track/${trackSlug}`);
  }

  const hasStarted = trackHasStarted(track);
  // Weeks-open-one-at-a-time cohorts (Field Ready) open Week 1 before day one.
  if (!gateIsAdmin && !hasStarted && !(isDateGated(track) && weekNum === 1)) {
    // Back to the course, which carries the pre-start banner ("Starts Monday,
    // July 13 · 6:30 PM EDT") and locked cards that each name their own date.
    // A dedicated locked page here would only restate that on an empty screen.
    redirect(`/dashboard/track/${trackSlug}`);
  }

  // Coming-soon guard. If the week has a `comingSoonUntil` date still in the
  // future, render a placeholder regardless of how the student got here —
  // direct URL, link, etc. The overview grid renders these cells as
  // non-clickable, but this catches anyone who hits the URL directly.
  // Admins bypass so instructors can prep future sessions.
  if (weekContent.comingSoonUntil && !gateIsAdmin) {
    const unlockDate = new Date(weekContent.comingSoonUntil);
    if (new Date() < unlockDate) {
      // Display via the noon-anchored helper — formatting the raw Date can
      // slip to the prior day when the value is a bare YYYY-MM-DD.
      const dateLabel = formatCohortDate(weekContent.comingSoonUntil, {
        month: "long",
        day: "numeric",
        year: "numeric",
      });
      return (
        <div className="mx-auto w-full max-w-2xl px-4 sm:px-5 py-8">
          <Link
            href={`/dashboard/track/${trackSlug}`}
            className="mb-6 inline-flex items-center gap-1.5 text-sm text-ink-faint hover:text-ink transition-colors py-2"
          >
            <ArrowLeft size={16} />
            Back to {track.shortName}
          </Link>
          <div className="border border-rule bg-neutral-50 p-8 text-center">
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-ink-faint mb-2">
              {unitName}
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-ink">
              {weekContent.title}
            </h1>
            <p className="mt-4 text-base text-ink-soft">
              This session opens on <strong>{dateLabel}</strong>.
            </p>
          </div>
        </div>
      );
    }
  }

  // Evaluate track gates. Each gate declares a condition that must be met
  // before the student can view content. We stop at the first unmet gate.
  const declaredGates = track.gates ?? (
    track.intakeRequired && track.intakeQuestions?.length
      ? [{ type: "intake" as const, surveyKey: trackSlug, questions: track.intakeQuestions }]
      : []
  );

  // `prerequisiteTrackSlug` has been in TrackConfig since the Catalyst journey
  // work and was read by nothing. This is where it starts meaning something.
  // DB-built tracks have no config of their own, so they declare theirs in
  // DB_TRACK_PREREQUISITES instead.
  const requiredTrack =
    track.prerequisiteTrackSlug ?? DB_TRACK_PREREQUISITES[trackSlug];
  const gates: TrackGate[] = requiredTrack
    ? [{ type: "prerequisite", trackSlug: requiredTrack }, ...declaredGates]
    : declaredGates;

  if (gates.length > 0 && isSupabaseConfigured()) {
    for (const gate of gates) {
      if (gate.type === "prerequisite") {
        const done = await hasCompletedTrack(gate.trackSlug);
        if (!done) {
          const required = getTrackBySlug(program, gate.trackSlug);
          return (
            <LockedByPrerequisite
              trackName={track.name}
              requiredSlug={gate.trackSlug}
              requiredName={required?.name ?? "the previous phase"}
            />
          );
        }
        continue;
      }

      if (gate.type === "intake") {
        const intakeStatus = await getSurveyStatus(`intake-${gate.surveyKey}`);
        if (!intakeStatus.completed) {
          return (
            <div className="mx-auto w-full max-w-2xl py-4">
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 text-sm text-ink-faint hover:text-ink transition-colors mb-2 py-2 px-4 sm:px-5"
              >
                <ArrowLeft size={16} />
                Back to Dashboard
              </Link>
              <IntakeForm
                trackSlug={trackSlug}
                trackName={track.name}
                programSlug={program.slug}
                questions={gate.questions}
              />
            </div>
          );
        }
      }
    }
  }

  const now = new Date();
  const trackStarted = trackHasStarted(track, now);
  // Shared with the redirect + overview: advances to the current Day on a
  // day-gated camp instead of pinning at Day 1 all week.
  const currentWeek = resolveCurrentUnit(track, now);

  // One week at a time on a cohort track: a future week bounces to the course
  // page, whose schedule shows it locked with its date (same as pre-start).
  if (!gateIsAdmin && isDateGated(track) && weekNum > Math.max(currentWeek, 1)) {
    redirect(`/dashboard/track/${trackSlug}`);
  }

  // Fetch session content, student progress, and current user in parallel
  const [sessionContent, weekProgress, sessionCtx, progressMap] = await Promise.all([
    isSupabaseConfigured() ? getSessionContent(trackSlug, weekNum) : null,
    isSupabaseConfigured() ? getWeekProgress(trackSlug, weekNum).catch(() => null) : null,
    isSupabaseConfigured() ? getSessionContext().catch(() => null) : null,
    isSupabaseConfigured() && isSequentialGated(track)
      ? getTrackProgressMap(trackSlug).catch(() => null)
      : null,
  ]);

  // Sequential gating (opt-in, self-paced only): a locked week renders a
  // placeholder regardless of how the student arrived. Admins preview freely.
  const isAdminViewer = canAccessAdminPanel(sessionCtx?.student?.role ?? "") && !learnerHere;
  if (progressMap && trackStarted && !isAdminViewer) {
    const unlockedThrough = highestUnlockedWeek(
      track,
      new Set(progressMap.watched),
      new Set(progressMap.submitted),
    );
    if (weekNum > unlockedThrough) {
      return (
        <div className="mx-auto w-full max-w-2xl px-4 sm:px-5 py-8">
          <Link
            href={`/dashboard/track/${trackSlug}`}
            className="mb-6 inline-flex items-center gap-1.5 text-sm text-ink-faint hover:text-ink transition-colors py-2"
          >
            <ArrowLeft size={16} />
            Back to {track.shortName}
          </Link>
          <div className="border border-rule bg-neutral-50 p-8 text-center">
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-ink-faint mb-2">
              {unitName}
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-ink">
              {weekContent.title}
            </h1>
            <p className="mt-4 text-base text-ink-soft">
              Finish <strong>{unitText(display, unlockedThrough, unit)}</strong> to unlock this {unit.toLowerCase()}.
            </p>
          </div>
        </div>
      );
    }
  }

  const {
    title: displayTitle,
    subtitle: displaySubtitle,
    description: displayDescription,
    objectives: displayObjectives,
    homeworkInstructions,
    meetingLinks,
    sessionStatuses,
    recordingUrls,
    resources,
  } = resolveSessionContent(weekContent, sessionContent);

  // Instructor mode: a session_lessons row means the AI instructor runs this
  // session in a hosted lab (src/lib/instructor). Data-driven, no flag.
  const { data: lessonRow } = await createServiceClient()
    .from("session_lessons")
    .select("week_number")
    .eq("track", trackSlug)
    .eq("week_number", weekNum)
    .maybeSingle();
  const hasInstructor = !!lessonRow;
  const hasStage = STAGED_SESSIONS.has(`${trackSlug}:${weekNum}`);

  // Submissions can be disabled per-week (e.g. Forte's conceptual weeks 1-2),
  // overriding the track-level default. When off, the homework checklist row
  // and the SubmissionForm both hide, and "completed" only requires the video.
  const trackSubmissionsEnabled = track.submissionsEnabled !== false;
  const weekSubmissionsEnabled =
    trackSubmissionsEnabled && weekContent.submissionsEnabled !== false;

  const adminMarkedComplete = sessionStatuses.every((s) => s === "completed");
  const studentCompleted = weekSubmissionsEnabled
    ? (weekProgress?.completed ?? false)
    : (weekProgress?.videoWatched ?? false);
  const isCompleted = trackStarted && (adminMarkedComplete || studentCompleted);
  const isCurrent = trackStarted && weekNum === currentWeek && !isCompleted;

  const hasRecording = weekContent.sessions.some((_, i) => !!recordingUrls[i]);

  // Recordings imported from Zoom live in a PRIVATE bucket and are stored as
  // `bucket:path`, not a URL — a signed URL written to the database would be
  // expired long before a student clicked it. Sign per request instead, and
  // pass anything already http(s) straight through (Drive links, YouTube, the
  // Zoom share links added by hand before the importer existed).
  const playbackUrls = await Promise.all(
    recordingUrls.map(async (raw) => {
      if (!raw) return raw;
      if (/^https?:\/\//i.test(raw)) return raw;
      // Vercel Blob (private): mint a presigned URL for this request.
      if (raw.startsWith("blob:")) {
        return await signRecordingUrl(raw.slice(5));
      }
      const match = /^([a-z0-9][a-z0-9-]*):(.+)$/i.exec(raw);
      if (!match) return raw;
      const [, bucket, objectPath] = match;
      const { data } = await createServiceClient()
        .storage.from(bucket)
        // Long enough to watch a three-hour class without the link dying
        // mid-playback.
        .createSignedUrl(objectPath, 60 * 60 * 6);
      return data?.signedUrl ?? null;
    }),
  );
  const showChecklist = isSupabaseConfigured() && weekSubmissionsEnabled;
  // Self-paced tracks unlock the watch button and the submission form on every
  // week regardless of `currentWeek` — the date gate only matches cohort-style
  // tracks. Without this, a self-paced track with a future `startDate` would
  // render videos and forms invisibly until launch day.
  // A week explicitly date-gated via `comingSoonUntil` unlocks the moment its
  // date passes: on a day-gated bootcamp `computeCurrentWeek` stays at 1 for
  // the whole camp (weeks are days), so without this Day 2 would be reachable
  // on July 8 but its video would stay hidden.
  const comingSoonPassed =
    !!weekContent.comingSoonUntil && now >= new Date(weekContent.comingSoonUntil);
  const unlocked =
    track.selfPaced ||
    isCurrent ||
    isCompleted ||
    weekNum < currentWeek ||
    comingSoonPassed ||
    (isDateGated(track) && weekNum === 1);

  const sessionsLabel = weekContent.sessions.length === 1 ? "Session" : "Sessions";

  // Exit survey: only for courses that turned it on, only for an enrolled
  // learner on an unlocked week. null = show nothing.
  const exitSurvey =
    track.exitSurveyEnabled && isSupabaseConfigured() && unlocked
      ? await getMyExitSurveys(trackSlug, weekNum).catch(() => null)
      : null;

  // The unit's scheduled clock (date + time) as the course schedule holds it —
  // the same row the live-join window and the unlock gate below read.
  const weekClock = track.weekSummaries.find((ws) => ws.week === weekNum);

  // "Session 1 · Mon, Nov 9" / "Session 2 · Thu, Nov 12": labels the
  // Materials groups and homework so learners know what's due before which class.
  const sessionDateList = sessionDates(
    weekClock?.date,
    weekContent.sessions.length,
    track.officeHours,
  );
  const sessionLabels = sessionDateList.map((d, i) => sessionLabel(i, d));
  const todayET = now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const groupMaterialsBySession =
    weekContent.sessions.length > 1 && resources.some((r) => (r.session ?? 1) > 1);

  // Header data, hoisted so both the normal header and the merged staged-
  // session stage below can use it — one subtitle line, computed once.
  const isSingleSession = weekContent.sessions.length === 1;
  const headerSession = isSingleSession ? weekContent.sessions[0] : null;
  const headerAction =
    isSingleSession
      ? // A completed session already carries the "Session Ended" badge in
        // the header — repeating it here said it twice on one card.
        sessionStatuses[0] === "completed" ? null
        : meetingLinks[0] && !isZoomLink(meetingLinks[0]) ? (
          <a
            href={meetingLinks[0]!}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3.5 py-2.5 min-h-[44px] transition-colors w-full sm:w-auto"
          >
            <Video size={14} />
            Join Session
          </a>
        ) : null
      : null;
  // The date on this line comes from the schedule, never from the subtitle
  // text. Sessions were authored with the day typed in ("Domain 4 · Sep 3"),
  // which freezes on the day it was written: Security+ moved its back half two
  // weeks and every header still announced the original date — session 16 read
  // "Sep 3" on 2026-09-17, the evening it actually ran. Drop the typed date
  // when the schedule has one, and print the scheduled day instead.
  const scheduledDay = weekClock?.date
    ? formatCohortDate(weekClock.date, { weekday: "short", month: "short", day: "numeric" })
    : null;
  const subtitleSansDate = scheduledDay
    ? (displaySubtitle ?? "").replace(TYPED_TRAILING_DATE, "").trim()
    : displaySubtitle;
  const headerSubtitle = [track.instructor, subtitleSansDate, scheduledDay, headerSession?.time]
    .filter(Boolean)
    .join(" · ");

  // Zoom embed: resolve which sessions have active Zoom links.
  // `|| "Student"` matters: invite-created accounts start with EMPTY names and
  // the Zoom SDK hard-fails the join ("userName is empty") on a blank name.
  const zoomUserName =
    (sessionCtx?.student
      ? `${sessionCtx.student.first_name} ${sessionCtx.student.last_name}`.trim()
      : "") || "Student";
  const zoomUserEmail = sessionCtx?.student?.email ?? sessionCtx?.userEmail ?? "";
  // A session whose date has passed must not offer a live join. The only signal
  // here used to be an admin ticking "completed" on the session, and nobody does
  // that — so every past class kept rendering a live Zoom embed under a red LIVE
  // NOW badge, spinning on "Connecting to session…" forever. Two signals decide
  // it instead, neither of which needs anyone to remember anything:
  //
  //   · a recording exists — that IS the proof the session already happened, and
  //     it's what should occupy the slot the live video had, and
  //   · the week is behind the current one.
  //
  // SessionInfo carries only a title and a time, so there is no per-session
  // calendar date to compare; `weekNum < currentWeek` is the date signal the
  // track config actually supports.
  const weekIsPast = trackStarted && weekNum < currentWeek;
  // When the unit carries a real clock window (date + time + duration from the
  // schedule editor), use it: once the session is over — plus a 30-minute
  // grace for overruns — stop offering the live join even on the CURRENT
  // unit. The welcome-day pages showed "LIVE NOW · Connecting…" all afternoon
  // after the session ended (2026-08-07), which read as broken and buried the
  // replay. Units without a clock keep the existing week-based behavior.
  const sessionWindowPassed = (() => {
    if (!weekClock?.date || !weekClock.time) return false;
    const [h, m] = weekClock.time.split(":").map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return false;
    // ET wall clock → instant: derive the UTC offset for that calendar day.
    const noonUtc = new Date(`${weekClock.date}T12:00:00Z`);
    const etHourAtNoonUtc = Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        hour: "numeric",
        hour12: false,
      }).format(noonUtc),
    );
    const offsetHours = 12 - etHourAtNoonUtc; // 4 during EDT, 5 during EST
    const [y, mo, d] = weekClock.date.split("-").map(Number);
    const start = Date.UTC(y, mo - 1, d, h + offsetHours, m);
    const durationMs = (weekClock.durationMinutes ?? 90) * 60_000;
    const graceMs = 30 * 60_000;
    return now.getTime() > start + durationMs + graceMs;
  })();
  // Mirror gate for the other direction: a dated session must not offer a
  // live join BEFORE its calendar day either. Monday's Day 1 rendered
  // "LIVE NOW · Connecting…" on the Friday before (2026-08-07) — a spinner
  // pretending a future class is live.
  const sessionDayFuture = (() => {
    if (!weekClock?.date) return false;
    const todayET = now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    return weekClock.date > todayET;
  })();
  // A staged session folds the page header into its own pre-launch stage
  // (below) instead of showing both — same title and byline stated once.
  const mergedStageHeader =
    hasStage &&
    sessionDayFuture &&
    !weekIsPast &&
    (meetingLinks.some(Boolean) || hasInstructor) &&
    !!weekClock?.date;
  // Mirror gate for a day that's fully over: a dated session must not offer a
  // live join AFTER its calendar day either, even when the schedule carries no
  // time. Security+'s Aug 27 study session (dated, untimed) kept a live Zoom
  // embed up five days later — above that same session's replay — and the
  // recurring room happened to be live with a different class (2026-09-01).
  const sessionDayPassed = (() => {
    if (!weekClock?.date) return false;
    const todayET = now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    return weekClock.date < todayET;
  })();
  // A recording's presence implies the session happened — but ONLY for
  // past weeks. On the CURRENT unit a stray recording (seeded by course
  // setup, or imported early) must never hide the live Join: it blocked
  // students out of Endless Bootcamp's Presentation Day for two hours
  // (2026-08-06). Current unit → Join stays up unless an admin explicitly
  // marks the session completed or the unit's calendar day is over.
  // The clock gates above describe the week's FIRST session. A later session
  // with its own scheduled day (Field Ready: Mon kickoff, Thu workshop) is
  // gated on that day instead, or Monday being over would hide Thursday's join.
  const liveGateOpen = (i: number) => {
    const ownDate = i > 0 ? sessionDateList[i] : null;
    const dayOpen = ownDate
      ? ownDate === todayET
      : !sessionWindowPassed && !sessionDayFuture && !sessionDayPassed;
    return (
      sessionStatuses[i] !== "completed" &&
      !weekIsPast &&
      dayOpen &&
      (weekNum === currentWeek || !recordingUrls[i])
    );
  };
  const zoomSessions = weekContent.sessions
    .map((session, i) => ({
      index: i,
      session,
      parsed: meetingLinks[i] ? parseZoomLink(meetingLinks[i]!) : null,
      isActive: liveGateOpen(i),
    }))
    .filter((s) => s.parsed !== null && s.isActive);
  // Non-Zoom links render a "Join Session" panel instead of an embed (single-
  // session units only — mirrors the JSX gate below).
  const nonZoomLive =
    weekContent.sessions.length === 1 &&
    !!meetingLinks[0] &&
    !isZoomLink(meetingLinks[0]) &&
    liveGateOpen(0);
  // A live join and that session's replay must NEVER render together: while a
  // join is up the replay hides; once the join retires the replay is the only
  // surface left. (Both at once read as broken and invite students into
  // whatever is currently live on a recurring room.)
  const liveNow = new Set<number>([
    ...zoomSessions.map((s) => s.index),
    ...(nonZoomLive ? [0] : []),
  ]);

  const prevWeek = weekNum > 1 ? weekNum - 1 : null;
  const nextWeek = weekNum < track.totalWeeks ? weekNum + 1 : null;

  // ─── Stage copy ──────────────────────────────────────────────────────
  // The first paragraph of the session description is the hook — the thing
  // worth reading before anything else on the page. It moves onto the stage;
  // the rest of the description stays in the Brief tab, which picks up right
  // where the hook left off. A description with no leading <p> just leaves the
  // stage without a blurb; nothing breaks.
  const { lede: stageBlurb, rest: briefHtml } = splitLede(displayDescription);

  const liveLabel = (() => {
    if (!weekClock?.date) return undefined;
    const day = formatCohortDate(weekClock.date, {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
    if (!weekClock.time) return `Live cohort session — ${day}`;
    const [h, m] = weekClock.time.split(":").map(Number);
    const ampm = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `Live cohort session — ${day} at ${h12}:${String(m).padStart(2, "0")} ${ampm} ET`;
  })();

  // "Add to calendar" reuses the .ics endpoint the registration emails already
  // link to (/api/calendar/event) — no auth, no DB, it only describes an event.
  const calendarHref = (() => {
    if (!weekClock?.date) return undefined;
    const [y, mo, d] = weekClock.date.split("-").map(Number);
    const [h, mi] = (weekClock.time ?? "18:30").split(":").map(Number);
    const noonUtc = new Date(`${weekClock.date}T12:00:00Z`);
    const etHourAtNoonUtc = Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        hour: "numeric",
        hour12: false,
      }).format(noonUtc),
    );
    const offsetHours = 12 - etHourAtNoonUtc;
    const startMs = Date.UTC(y, mo - 1, d, (h ?? 18) + offsetHours, mi ?? 30);
    const endMs = startMs + (weekClock.durationMinutes ?? 90) * 60_000;
    const q = new URLSearchParams({
      title: `${track.shortName}: ${displayTitle}`,
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
      details: `${unitName} — ${track.name}`,
      uid: `${trackSlug}-${weekNum}@bccacademy.io`,
    });
    return `/api/calendar/event?${q.toString()}`;
  })();

  // Rendered server-side, so it is a snapshot rather than a ticking clock —
  // days and hours are what a learner actually needs, and both survive the
  // page being open for a while.
  const countdown = (() => {
    if (!weekClock?.date) return undefined;
    const [y, mo, d] = weekClock.date.split("-").map(Number);
    const [h, mi] = (weekClock.time ?? "18:30").split(":").map(Number);
    const target = Date.UTC(y, mo - 1, d, (h ?? 18) + 4, mi ?? 30);
    const ms = target - now.getTime();
    if (ms <= 0) return undefined;
    const days = Math.floor(ms / 86_400_000);
    const hours = Math.floor((ms % 86_400_000) / 3_600_000);
    const mins = Math.floor((ms % 3_600_000) / 60_000);
    return [
      { value: String(days).padStart(2, "0"), unit: "Days" },
      { value: String(hours).padStart(2, "0"), unit: "Hours" },
      { value: String(mins).padStart(2, "0"), unit: "Min" },
    ];
  })();

  // The checklist stopped being its own section at the bottom of the page and
  // became one line on the tab rail. Same two signals, counted.
  const checklistTotal = showChecklist
    ? (weekContent.videoUrl || hasRecording ? 1 : 0) + 1
    : 0;
  const checklistDone = showChecklist
    ? (weekContent.videoUrl || hasRecording
        ? weekProgress?.videoWatched
          ? 1
          : 0
        : 0) + (weekProgress?.homeworkSubmitted ? 1 : 0)
    : 0;

  return (
    <div className="mx-auto w-full max-w-2xl md:max-w-5xl px-4 sm:px-5 pt-4 pb-8">
      <WeekKeyboardNav
        prevHref={prevWeek ? `/dashboard/track/${trackSlug}/${prevWeek}` : null}
        nextHref={nextWeek ? `/dashboard/track/${trackSlug}/${nextWeek}` : null}
      />
      {/* Prev/next week nav renders into the breadcrumb row (#breadcrumb-actions)
         so it shares that line instead of stacking below. The "up to course"
         path is the breadcrumb's course crumb. */}
      <WeekNavPortal
        trackSlug={trackSlug}
        weekNum={weekNum}
        totalWeeks={track.totalWeeks}
        unitLabel={unit}
        prevLabel={display.get(weekNum - 1)?.text}
        nextLabel={display.get(weekNum + 1)?.text}
      />

      {/* Compact header. For single-session weeks the session title equals
         the week title, so we fold session metadata (time + Join action)
         into the header instead of repeating the title below. Multi-session
         weeks still render the dedicated Sessions list further down.

         Skipped when the merged staged-session stage renders instead (below):
         that stage carries this same title/subtitle on its own field, so
         showing both stacked the session's name and byline twice. */}
      {!mergedStageHeader && (
        <div className="mb-6">
          {/* The session's header sits on the field, always. It was a plain
             ink PageHeader with the field appearing only in three gated
             states (a future date, an idle AI instructor, a passed window),
             so most sessions never showed it and the product read as half
             redesigned. Same ground as the course page and the admin home. */}
          <PageHeader
            onField
            // The STUDENT-FACING number, not the internal week number. On a
            // course with a kickoff, internal week 2 is "Session 1" — the
            // recording card, the prev/next nav and the breadcrumb all said
            // Session 1 while this printed a big "02" beside them. An extra
            // (kickoff, exam day) carries no number, so it shows none.
            index={(() => {
              const n = display.get(weekNum)?.number;
              return n ? String(n).padStart(2, "0") : undefined;
            })()}
            badge={
              isCompleted || isCurrent ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                    isCompleted
                      ? "bg-green-50 text-green-600"
                      : "bg-primary/[0.08] text-primary"
                  }`}
                >
                  {isCompleted
                    ? weekContent.sessions.length > 1 ? "Sessions Ended" : "Session Ended"
                    : unit.toLowerCase() === "day" ? "Today" : `This ${unit}`}
                </span>
              ) : undefined
            }
            title={displayTitle}
            subtitle={headerSubtitle}
          />
          {headerAction && <div className="mt-4">{headerAction}</div>}
        </div>
      )}

      {/* Admin-only empty-state callout. Admins bypass the pre-start and
         coming-soon gates to prep future sessions, which means a contentless
         session renders as a silent blank page — indistinguishable from a bug
         (HFS Day 2, 2026-08-08). Name the state instead. Learners never see
         this: the gates redirect them or show the "opens on" placeholder. */}
      {isAdminViewer &&
        !displayDescription &&
        !(displayObjectives?.length) &&
        resources.length === 0 &&
        !hasRecording && (
          <div className="mb-8 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
            <p className="text-sm font-semibold text-amber-800">
              Nothing here yet — admin preview
            </p>
            <p className="mt-1 text-xs text-amber-800">
              This session has no description, objectives, resources, or recording, so
              learners will see an empty page once it unlocks. Add content in Manage
              Course → Session Content.
            </p>
          </div>
        )}

      {/* Before the session's day: the stage in its "not open yet" state. This
         replaced a quiet white card that sat in the player's slot — same job
         (name the state, don't leave a blank page), but it holds the top of
         the page instead of being one more panel in a stack, and it offers a
         countdown and a calendar link rather than nothing to do.

         A staged session (hasStage) folds the page header into this same
         field instead of stacking a second one above it — same title, same
         byline, same date, said once. Its own "Your session" card also skips
         the pre-launch state now (below), so a staff preview gets one field
         with a "Staff preview: start session" link, not three stacked blocks
         all naming the same session. */}
      {mergedStageHeader ? (
        <SessionStage
          state="before"
          headline={displayTitle}
          meta={headerSubtitle}
          blurb={stageBlurb || undefined}
          liveLabel={liveLabel}
          countdown={countdown}
          calendarHref={calendarHref}
          secondaryAction={
            isAdminViewer
              ? {
                  label: "Staff preview: start session",
                  href: `/dashboard/track/${trackSlug}/${weekNum}/live`,
                }
              : undefined
          }
        />
      ) : (
        sessionDayFuture &&
        !weekIsPast &&
        (meetingLinks.some(Boolean) || hasInstructor) &&
        weekClock?.date && (
          <SessionStage
            state="before"
            headline={`${unitName} opens ${formatCohortDate(weekClock.date, {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}`}
            blurb={stageBlurb || undefined}
            liveLabel={liveLabel}
            countdown={countdown}
            calendarHref={calendarHref}
          />
        )
      )}

      {/* Monday hours question: before the first session of a week after week 1,
         once, until answered. */}
      {exitSurvey && asksHours(weekNum, 1) && weekNum === currentWeek && !exitSurvey[1]?.hours_text && (
        <ExitHoursPopup trackSlug={trackSlug} weekNumber={weekNum} />
      )}

      {/* Zoom embeds — rendered for any session with an active Zoom meeting link.
         The meeting ID never appears in the DOM; students join through the SDK. */}
      {zoomSessions.length > 0 && (
        <div className="mb-8 space-y-6">
          {zoomSessions.map(({ index, session, parsed }) => (
            <ZoomEmbed
              key={index}
              meetingNumber={parsed!.meetingNumber}
              password={parsed!.password}
              userName={zoomUserName}
              userEmail={zoomUserEmail}
              trackSlug={trackSlug}
              weekNumber={weekNum}
              sessionNumber={index + 1}
              // Single-session weeks: the week title sits directly above the
              // embed, so repeating it next to LIVE NOW reads as clutter.
              sessionTitle={
                weekContent.sessions.length > 1
                  ? session.title === `Session ${index + 1}`
                    ? sessionLabels[index]
                    : `${sessionLabels[index]}: ${session.title}`
                  : undefined
              }
            />
          ))}
        </div>
      )}

      {/* Non-Zoom live sessions (Teams, Meet): single-session weeks have no
         sessions list below, so without this an external meeting link rendered
         NO join control at all. Same activity rules as the Zoom embed. Added
         for HFS camp week's Teams-hosted mock-interview days (2026-08-07). */}
      {nonZoomLive && meetingLinks[0] && (
          <div className="mb-8 flex flex-wrap items-center justify-between gap-3 panel px-4 py-4">
            <div>
              <p className="text-sm font-semibold text-ink">Live session</p>
              <p className="mt-0.5 text-xs text-ink-faint">
                {weekContent.sessions[0].time}
              </p>
            </div>
            <a
              href={meetingLinks[0]}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3.5 py-2.5 min-h-[44px] transition-colors"
            >
              <Video size={14} />
              Join Session
            </a>
          </div>
        )}

      {/* Between "session over" and "recording imported" the page would
         otherwise be empty — no embed, no replay — which reads as broken
         (welcome day, 2026-08-07). Say what's actually happening, in the
         stage's completed state so the top of the page still has an anchor. */}
      {sessionWindowPassed && !hasRecording && weekNum === currentWeek && (
        <SessionStage
          state="after"
          headline="Today's session has ended"
          blurb="The recording is processing and will appear right here — usually within an hour or two of the session wrapping up."
          completedNote={liveLabel}
        />
      )}

      {/* Session survey, single-session weeks: once the session is live or
         has a replay, its survey sits above the recording so the full-height
         player doesn't push it out of sight. Multi-session weeks keep each
         session's survey inside that session's row (below the tabs). */}
      {exitSurvey &&
        weekContent.sessions.length === 1 &&
        (liveNow.has(0) || playbackUrls[0]) && (
          <ExitSurveyForm
            trackSlug={trackSlug}
            weekNumber={weekNum}
            sessionNumber={1}
            title="Session survey"
            initialRating={exitSurvey[1]?.understanding ?? null}
            initialUnclear={exitSurvey[1]?.unclear_text ?? null}
          />
        )}

      {/* Config-level recording (e.g. Google Drive link set in the program
         config). Skipped when any session has an admin-uploaded recording —
         those are intentional overrides for this cohort and rendering both
         stacks duplicate cards on the page. */}
      {weekContent.videoUrl &&
        !recordingUrls.some((u) => !!u) &&
        liveNow.size === 0 && (
          <RecordingCard
            url={weekContent.videoUrl}
            title="Session Recording"
            subtitle={`${unitName} replay`}
            trackSlug={trackSlug}
            weekNumber={weekNum}
            showWatchButton={isSupabaseConfigured() && unlocked}
            initialWatched={weekProgress?.videoWatched ?? false}
          />
        )}

      {/* Admin-uploaded session recording, plus the one the Zoom cron
         imported. Single-session weeks only: the replay is the page's stage.
         Multi-session weeks keep each recording inside its session's row. */}
      {weekContent.sessions.length === 1 && playbackUrls[0] && !liveNow.has(0) && (
        // Never a replay under a live join for the same session.
        <RecordingCard
          url={playbackUrls[0]}
          title="Session Recording"
          subtitle={`${unitName} replay`}
          trackSlug={trackSlug}
          weekNumber={weekNum}
          showWatchButton={isSupabaseConfigured() && unlocked}
          initialWatched={weekProgress?.videoWatched ?? false}
        />
      )}

      {/* The lab itself. Idle, this renders AS the stage (the dark slab that
         anchors the page); once the learner starts, it becomes the live
         conversation exactly as before.

         !sessionDayFuture matters: the stage has a BEFORE state that renders
         above (countdown, add-to-calendar), and without this gate both drew
         at once — "Session 1 opens Monday" stacked on top of "Open now ·
         Start Session 1", offering a lab that isn't open yet. One session,
         one stage, exactly one state. */}
      {/* A session with a built stage opens INTO it. Without this the route
         existed but nothing in the platform led to it — `hasStage` was
         computed and then never read, so the only way in was typing the URL,
         which is not a way in at all.

         Staff preview before session day is now the merged stage's own
         "Staff preview: start session" link (above), not this card — a
         facilitator still gets in early to rehearse, just from one object
         instead of two stacked ones naming the same session. */}
      {hasStage && !sessionDayFuture && (
        <section className="mb-8 overflow-hidden rounded-2xl border border-rule bg-surface-elevated">
          <div className="border-b border-rule px-6 py-4">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-ink-faint">
              Your session
            </p>
            <h2 className="mt-1 text-lg font-semibold text-ink">{displayTitle}</h2>
          </div>
          <div className="px-6 py-6">
            <p className="mb-5 max-w-[52ch] text-sm leading-relaxed text-ink-soft">
              Ninety minutes, four parts, and an instructor who talks you through it.
              You answer as you go — nothing to install, and you never write code.
              Turn your sound on before you start.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href={`/dashboard/track/${trackSlug}/${weekNum}/live`}
                className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90"
              >
                Start {unitName}
                <span aria-hidden>&rarr;</span>
              </Link>
            </div>
          </div>
        </section>
      )}

      {hasInstructor && !hasStage && !sessionDayFuture && (
        <InstructorPanel
          trackSlug={trackSlug}
          weekNumber={weekNum}
          unitName={unitName}
          sessionTitle={displayTitle}
          firstName={gateCtx?.student?.first_name ?? null}
          initiallyComplete={weekProgress?.videoWatched ?? false}
          stage={{
            headline: stageBlurb ? undefined : displayTitle,
            blurb: stageBlurb || undefined,
            liveLabel,
            calendarHref,
            startNote: "You can stop and pick it up later.",
          }}
        />
      )}

      {/* Everything that used to stack as its own full-width panel down the
         page — brief, materials, reflection — is one tab strip under the
         stage. Nothing about how these render changed; only where they live. */}
      <SessionTabs
        progressLabel={
          checklistTotal > 0
            ? `${checklistDone} of ${checklistTotal} complete`
            : undefined
        }
        progressComplete={checklistTotal > 0 && checklistDone === checklistTotal}
        tabs={[
          {
            id: "brief",
            label: "Brief",
            content:
              briefHtml || displayObjectives.length > 0 ? (
                <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_372px] lg:gap-11">
                  {briefHtml ? (
                    <div
                      className="prose prose-sm max-w-[640px] leading-relaxed text-ink-soft prose-headings:text-ink prose-a:text-accent prose-strong:text-ink"
                      dangerouslySetInnerHTML={{ __html: sanitizeRichText(briefHtml) }}
                    />
                  ) : (
                    <div />
                  )}
                  {displayObjectives.length > 0 && (
                    <div className="panel flex flex-col gap-4 px-5 py-5">
                      <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
                        What you&apos;ll cover
                      </h2>
                      <ul className="flex flex-col gap-3.5">
                        {displayObjectives.map((obj, i) => (
                          <li key={i} className="flex items-start gap-3.5">
                            <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border border-rule text-[11px] font-bold tabular-nums text-ink-faint">
                              {i + 1}
                            </span>
                            <span className="text-[14.5px] leading-relaxed text-ink">
                              {obj}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : null,
          },
          {
            id: "materials",
            label: "Materials",
            count: resources.length,
            content:
              resources.length > 0 && groupMaterialsBySession ? (
                // Multi-session week with materials assigned to later sessions:
                // group them under each session's day so learners see what's
                // due before Thursday's class and what comes after it.
                <div className="max-w-4xl space-y-8">
                  {sessionLabels.map((label, s) => {
                    const items = resources.filter(
                      (r) => Math.min(r.session ?? 1, sessionLabels.length) === s + 1,
                    );
                    return items.length > 0 ? (
                      <section key={s}>
                        <h3 className="mb-3 text-xs font-medium uppercase tracking-[0.14em] text-ink-faint">
                          {label}
                        </h3>
                        <ul className="grid gap-3 sm:grid-cols-2">
                          {items.map((r, i) => (
                            <li key={i} className={r.embed ? "sm:col-span-2" : undefined}>
                              <ResourceLink resource={r} trackSlug={trackSlug} weekNum={weekNum} />
                            </li>
                          ))}
                        </ul>
                      </section>
                    ) : null;
                  })}
                </div>
              ) : resources.length > 0 ? (
                <ul className="grid max-w-4xl gap-3 sm:grid-cols-2">
                  {resources.map((r, i) => (
                    <li key={i} className={r.embed ? "sm:col-span-2" : undefined}>
                      <ResourceLink resource={r} trackSlug={trackSlug} weekNum={weekNum} />
                    </li>
                  ))}
                </ul>
              ) : null,
          },
          {
            id: "reflection",
            label: weekSubmissionsEnabled ? "Submit" : "Reflection",
            content:
              unlocked &&
              isSupabaseConfigured() &&
              (weekSubmissionsEnabled || track.reflectionsEnabled !== false) ? (
                <SubmissionsReflectionsSection
                  trackSlug={trackSlug}
                  weekNum={weekNum}
                  weekContent={weekContent}
                  homeworkInstructions={homeworkInstructions}
                  sessionLabels={sessionLabels}
                  showSubmissions={weekSubmissionsEnabled}
                  showReflections={track.reflectionsEnabled !== false}
                  defaultReflectionPrompts={track.defaultReflectionPrompts}
                />
              ) : null,
          },
        ]}
      />

      {/* Sessions, multi-session weeks only (single-session weeks fold their
         metadata into the header above). One row per session, and everything
         that belongs to a session lives in its row: status or join, its
         recording, its survey. These used to be three separate stacks above
         the tabs, which split each session across the page and pushed the
         brief and the work about two screens down. */}
      {weekContent.sessions.length > 1 && (
        <section className="mb-8">
          <h2 className="mb-3 text-xs font-medium uppercase tracking-[0.14em] text-ink-faint">
            {sessionsLabel}
          </h2>
          <div className="panel divide-y divide-rule">
            {weekContent.sessions.map((session, i) => {
              // Same rule as the Zoom embed above: a session that already
              // happened shows "Session ended", not a Join button. Without the
              // recording/past-week test this offered a live join to a Google
              // Meet link for a class held two weeks ago.
              // A later session with its own date (Field Ready's Thursday) ends
              // on its own day, not when Monday's window passes, and offers no
              // join before that day.
              const ownDate = i > 0 ? sessionDateList[i] : null;
              const windowPassed = ownDate ? ownDate < todayET : sessionWindowPassed;
              const notYet = !!ownDate && ownDate > todayET;
              const live = liveNow.has(i);
              const ended =
                sessionStatuses[i] === "completed" ||
                !!recordingUrls[i] ||
                weekIsPast ||
                windowPassed;
              const status = live ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <span className="h-2 w-2 rounded-full bg-red-600" aria-hidden />
                  Live now
                </span>
              ) : ended ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-success-text">
                  <CheckCircle size={14} />
                  Session ended
                </span>
              ) : meetingLinks[i] && !isZoomLink(meetingLinks[i]) && !notYet ? (
                <a
                  href={meetingLinks[i]!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3.5 py-2.5 min-h-[44px] transition-colors w-full sm:w-auto"
                >
                  <Video size={14} />
                  Join Session
                </a>
              ) : notYet ? (
                <span className="text-xs text-ink-faint">Upcoming</span>
              ) : null;

              const replayUrl = live ? null : playbackUrls[i];
              const showSurvey = !!exitSurvey && (live || !!playbackUrls[i]);
              const surveyRow = exitSurvey?.[i + 1];
              // Open by default only on the newest session that has a replay,
              // and only while nothing is live: one player and at most one
              // unanswered form on screen, never the old stack.
              const isLatestReplay =
                liveNow.size === 0 && !!replayUrl && !playbackUrls.slice(i + 1).some(Boolean);

              return (
                <div key={i} className="px-4 py-3 sm:px-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-3.5">
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-rule text-xs font-bold tabular-nums text-ink-soft">
                        {i + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-ink">
                          {/* Builder courses title sessions "Session N", which
                             read "Session 1: Session 1"; show the day instead. */}
                          {session.title === `Session ${i + 1}`
                            ? sessionLabels[i]
                            : `${sessionLabels[i]}: ${session.title}`}
                        </p>
                        <p className="mt-0.5 text-xs text-ink-faint">{session.time}</p>
                      </div>
                    </div>
                    {status && <div className="ml-[46px] shrink-0 sm:ml-0">{status}</div>}
                  </div>

                  {(replayUrl || showSurvey) && (
                    <div className="mt-1 sm:ml-[46px]">
                      {replayUrl && (
                        <RecordingCard
                          variant="row"
                          defaultOpen={isLatestReplay}
                          url={replayUrl}
                          title={`Session ${i + 1} Recording`}
                          trackSlug={trackSlug}
                          weekNumber={weekNum}
                          showWatchButton={isSupabaseConfigured() && unlocked}
                          initialWatched={weekProgress?.videoWatched ?? false}
                        />
                      )}
                      {showSurvey && (
                        <ExitSurveyForm
                          variant="row"
                          defaultOpen={isLatestReplay && surveyRow?.understanding == null}
                          trackSlug={trackSlug}
                          weekNumber={weekNum}
                          sessionNumber={i + 1}
                          title="Session survey"
                          initialRating={surveyRow?.understanding ?? null}
                          initialUnclear={surveyRow?.unclear_text ?? null}
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

async function SubmissionsReflectionsSection({
  trackSlug,
  weekNum,
  weekContent,
  homeworkInstructions,
  sessionLabels,
  showSubmissions,
  showReflections,
  defaultReflectionPrompts,
}: {
  trackSlug: string;
  weekNum: number;
  weekContent: WeekConfig;
  homeworkInstructions: string[];
  sessionLabels: string[];
  showSubmissions: boolean;
  showReflections: boolean;
  defaultReflectionPrompts?: string[];
}) {
  const [existingSubmission, existingReflection] = await Promise.all([
    showSubmissions
      ? getSubmission(trackSlug, weekNum).catch(() => null)
      : null,
    showReflections
      ? getReflection(trackSlug, weekNum).catch(() => null)
      : null,
  ]);

  // Feedback lookups depend on submission/reflection IDs from above, so
  // they're necessarily serial-to-those — but each side is parallel.
  const [submissionFeedback, reflectionFeedback] = await Promise.all([
    existingSubmission?.id
      ? getFeedback(existingSubmission.id, undefined).catch(() => [])
      : [],
    existingReflection?.id
      ? getFeedback(undefined, existingReflection.id).catch(() => [])
      : [],
  ]);

  const reflectionPrompts =
    weekContent.reflectionPrompts ?? defaultReflectionPrompts ?? [];

  return (
    <div className="mt-6 space-y-4">
      {showSubmissions &&
        homeworkInstructions.map((text, i) =>
          text ? (
            <p
              key={`hw-${i}`}
              className="whitespace-pre-line rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm text-ink"
            >
              {homeworkInstructions.length > 1 && (
                <span className="mb-1 block text-xs font-medium uppercase tracking-[0.14em] text-ink-faint">
                  {sessionLabels[i] ?? `Session ${i + 1}`} homework
                </span>
              )}
              {text}
            </p>
          ) : null,
        )}
      {showSubmissions && (
        <SubmissionForm
          trackSlug={trackSlug}
          weekNumber={weekNum}
          prompts={weekContent.submissionPrompts}
          existing={existingSubmission}
          feedback={submissionFeedback}
        />
      )}
      {showReflections && reflectionPrompts.length > 0 && (
        <ReflectionForm
          trackSlug={trackSlug}
          weekNumber={weekNum}
          prompts={reflectionPrompts}
          existing={existingReflection}
          feedback={reflectionFeedback}
        />
      )}
    </div>
  );
}

/**
 * Pull the first paragraph off a rich-text description. It becomes the stage's
 * blurb; the remainder stays in the Brief tab so nothing is duplicated and
 * nothing is lost. Tag-stripped because the stage renders it as text, not HTML.
 */
function splitLede(html: string | undefined | null): { lede: string; rest: string } {
  const source = html ?? "";
  const match = /^\s*<p[^>]*>([\s\S]*?)<\/p>/i.exec(source);
  if (!match) return { lede: "", rest: source };
  const lede = match[1]
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .trim();
  // A one-word or empty first paragraph is a formatting artifact, not a hook.
  if (lede.split(/\s+/).length < 4) return { lede: "", rest: source };
  return { lede, rest: source.slice(match[0].length) };
}
