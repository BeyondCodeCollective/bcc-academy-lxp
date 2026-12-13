import { cronRoute } from "@/lib/cron-run";
import { NextResponse } from "next/server";
import { drainContactSync } from "@/lib/contact-sync";

export const dynamic = "force-dynamic";

// Every 5 minutes: deliver queued contacts (Mailchimp today). Auth mirrors the
// other crons: no CRON_SECRET set means accept all (preview/local).
export const GET = cronRoute("contact-sync", async () => {
  const result = await drainContactSync();
  return NextResponse.json({ ok: true, ...result });
});
