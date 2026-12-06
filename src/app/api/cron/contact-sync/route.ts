import { NextResponse } from "next/server";
import { drainContactSync } from "@/lib/contact-sync";

export const dynamic = "force-dynamic";

// Every 5 minutes: deliver queued contacts (Mailchimp today). Auth mirrors the
// other crons: no CRON_SECRET set means accept all (preview/local).
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const result = await drainContactSync();
  return NextResponse.json({ ok: true, ...result });
}
