// Slack Events API: DMs to the bot and @mentions. Verifies the signature, acks
// inside Slack's 3 second window, and does the real work after the response.

import { after } from "next/server";
import { verifySlackRequest } from "@/lib/slack-agent/verify";
import { handleMessage, postReply } from "@/lib/slack-agent/handler";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type SlackEvent = {
  type: string;
  user?: string;
  text?: string;
  channel?: string;
  channel_type?: string;
  ts?: string;
  thread_ts?: string;
  bot_id?: string;
  subtype?: string;
};

export async function POST(req: Request) {
  const secret = process.env.SLACK_SIGNING_SECRET;
  if (!secret || !process.env.SLACK_BOT_TOKEN || !process.env.SLACK_TEAM_ID || !process.env.SLACK_PROPOSAL_SECRET) {
    return new Response("Slack agent is not configured", { status: 503 });
  }
  const rawBody = await req.text();
  const check = verifySlackRequest({
    secret,
    timestamp: req.headers.get("x-slack-request-timestamp"),
    signature: req.headers.get("x-slack-signature"),
    rawBody,
  });
  if (!check.ok) return new Response("Unauthorized", { status: 401 });

  let body: { type?: string; challenge?: string; team_id?: string; event?: SlackEvent };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  if (body.type === "url_verification" && typeof body.challenge === "string") {
    return Response.json({ challenge: body.challenge });
  }
  // Slack retries when it doesn't hear back in time; the first delivery is already handled.
  if (req.headers.get("x-slack-retry-num")) return new Response("ok");
  if (body.team_id !== process.env.SLACK_TEAM_ID) return new Response("ok");

  const ev = body.event;
  const isDm = ev?.type === "message" && ev.channel_type === "im";
  const isMention = ev?.type === "app_mention";
  if (!ev || !(isDm || isMention) || !ev.user || !ev.channel || ev.bot_id || ev.subtype) {
    return new Response("ok");
  }

  const text = (ev.text ?? "").replace(/<@[A-Z0-9]+>/g, "").trim();
  const target = { channel: ev.channel, user: ev.user, threadTs: isMention ? (ev.thread_ts ?? ev.ts) : undefined };
  after(async () => {
    try {
      await postReply(target, await handleMessage({ slackUser: ev.user!, text }));
    } catch (e) {
      console.error("[slack-agent] event failed:", e);
    }
  });
  return new Response("ok");
}
