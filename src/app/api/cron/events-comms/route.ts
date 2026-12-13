import { cronRoute } from "@/lib/cron-run";
import { NextResponse } from "next/server";
import { sendDueReminders, sendDueSurveys } from "@/lib/events-comms";
import { linkEventHistory } from "@/lib/events-bridge";

export const dynamic = "force-dynamic";

// Daily (14:00 UTC, mid-morning US): day-before reminders and post-event
// survey invites for events. Auth mirrors the other crons.
export const GET = cronRoute("events-comms", async (request: Request) => {
  const origin =
    process.env.VERCEL_ENV === "production"
      ? "https://bccacademy.io"
      : `${request.headers.get("x-forwarded-proto") ?? "https"}://${request.headers.get("host") ?? "bccacademy.io"}`;
  const reminders = await sendDueReminders(origin);
  const surveys = await sendDueSurveys(origin);
  // Attendees whose family got learner accounts since they registered.
  const linked = await linkEventHistory();
  return NextResponse.json({ ok: true, reminders, surveys, linked });
});
