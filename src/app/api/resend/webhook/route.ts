import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { toEmailEventRow, verifyResendSignature } from "@/lib/email-events";

export const dynamic = "force-dynamic";

// Resend delivery webhook: records bounces, complaints, failures and
// suppressions in `email_events` so the Slack health check can report them.
// Set RESEND_WEBHOOK_SECRET (the `whsec_...` value) and point a Resend webhook
// at /api/resend/webhook. Without the secret every request is refused.
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return new NextResponse("Webhook not configured", { status: 503 });

  const body = await request.text();
  const id = request.headers.get("svix-id");
  const ok = verifyResendSignature(
    body,
    { id, timestamp: request.headers.get("svix-timestamp"), signature: request.headers.get("svix-signature") },
    secret,
  );
  if (!ok || !id) return new NextResponse("Invalid signature", { status: 401 });

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return new NextResponse("Bad JSON", { status: 400 });
  }
  const row = toEmailEventRow(id, payload);
  if (!row) return NextResponse.json({ ok: true, ignored: true });

  const { error } = await createServiceClient().from("email_events").upsert(row, { onConflict: "provider_event_id", ignoreDuplicates: true });
  if (error) {
    console.error("[resend/webhook]", error.message);
    // Table not created yet (migration unapplied): acknowledge so Resend does not retry forever.
    if (error.code === "42P01" || error.code === "PGRST205") return NextResponse.json({ ok: true, recorded: false });
    return NextResponse.json({ ok: false }, { status: 500 }); // Resend retries
  }
  return NextResponse.json({ ok: true });
}
