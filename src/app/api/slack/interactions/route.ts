// Slack interactivity: the Confirm and Cancel buttons on a confirm card. Same
// signature check as the events route; the write happens after the 3 second ack.

import { after } from "next/server";
import { verifySlackRequest } from "@/lib/slack-agent/verify";
import { handleConfirm, replaceCard } from "@/lib/slack-agent/handler";
import { CANCEL_ID, CONFIRM_ID } from "@/lib/slack-agent/proposal";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Interaction = {
  type?: string;
  team?: { id?: string };
  user?: { id?: string };
  response_url?: string;
  actions?: { action_id?: string; value?: string }[];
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

  let payload: Interaction;
  try {
    payload = JSON.parse(new URLSearchParams(rawBody).get("payload") ?? "");
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  if (payload.team?.id !== process.env.SLACK_TEAM_ID) return new Response("ok");
  const click = payload.actions?.[0];
  const user = payload.user?.id;
  const responseUrl = payload.response_url;
  if (payload.type !== "block_actions" || !click || !user || !responseUrl) return new Response("ok");

  after(async () => {
    try {
      if (click.action_id === CANCEL_ID) {
        await replaceCard(responseUrl, "Cancelled. Nothing was changed.");
      } else if (click.action_id === CONFIRM_ID) {
        const reply = await handleConfirm({ slackUser: user, value: click.value ?? "" });
        await replaceCard(responseUrl, reply.text);
      }
    } catch (e) {
      console.error("[slack-agent] interaction failed:", e);
    }
  });
  return new Response("ok");
}
