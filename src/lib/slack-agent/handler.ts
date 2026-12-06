// The two flows. handleMessage: text in, confirm card (or a question) out, and
// NOTHING written. handleConfirm: re-check everything, re-read the live value,
// refuse if it moved, otherwise execute through the shared core and audit-log.

import { slackCall } from "@/lib/slack";
import { ACTIONS } from "./actions";
import { logSlackChange } from "./audit";
import { mayRun, REFUSAL, resolveSlackActor, type ActorResult } from "./authz";
import {
  cardBlocks,
  cardFallbackText,
  decodeToken,
  encodeToken,
  hashValue,
  resultBlocks,
} from "./proposal";
import { understandMessage } from "./understand";
import type { Intent, Prepared } from "./types";

export type Reply = { text: string; blocks?: unknown[]; ephemeral?: boolean };

export type Deps = {
  resolveActor: (slackUserId: string) => Promise<ActorResult>;
  understand: (text: string, today: string) => Promise<Intent>;
  now: () => number;
};

export const defaultDeps: Deps = {
  resolveActor: resolveSlackActor,
  understand: understandMessage,
  now: () => Date.now(),
};

export const todayEastern = (now: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(now));

const UNSUPPORTED =
  "I can change a session's date or time, post a course announcement, add emails to a course allowlist, or edit landing page copy. Tell me which, with the course or page name.";
const AI_DOWN = "I can't reach my language model right now, so I can't read requests. The admin works as usual; try me again in a few minutes.";

/** Message text to a reply. Never writes to the database. */
export async function handleMessage(
  args: { slackUser: string; text: string },
  deps: Deps = defaultDeps,
): Promise<Reply> {
  const who = await deps.resolveActor(args.slackUser);
  if (!who.ok) return { text: who.reply };
  const text = args.text.trim();
  if (!text) return { text: UNSUPPORTED };

  let intent: Intent;
  try {
    intent = await deps.understand(text, todayEastern(deps.now()));
  } catch (e) {
    console.error("[slack-agent] understand failed:", e);
    return { text: AI_DOWN };
  }
  if (intent.action === "unsupported") return { text: intent.clarification || UNSUPPORTED };
  if (!mayRun(who.actor, intent.action)) return { text: REFUSAL };

  let prepared: Prepared;
  try {
    prepared = await ACTIONS[intent.action].prepare(who.actor, intent, todayEastern(deps.now()));
  } catch (e) {
    console.error("[slack-agent] prepare failed:", e);
    return { text: "Something went wrong reading that. Nothing was changed." };
  }
  if (!prepared.ok) return { text: prepared.ask };
  // The model may have a question of its own even when the rest resolved
  // (for example, a second action in the message). Ask first.
  if (intent.clarification) return { text: intent.clarification };

  const token = encodeToken(prepared.proposal, args.slackUser, deps.now());
  if (!token) return { text: "That request is too long to confirm here. Shorten it, or use the admin." };
  return {
    text: cardFallbackText(prepared.proposal),
    blocks: cardBlocks(prepared.proposal, token),
    ephemeral: true,
  };
}

/** Confirm click. Returns the text that replaces the card. */
export async function handleConfirm(
  args: { slackUser: string; value: string },
  deps: Deps = defaultDeps,
): Promise<Reply> {
  const token = decodeToken(args.value);
  if (!token) return { text: "That request is no longer valid. Nothing was changed." };
  if (token.u !== args.slackUser) return { text: "Only the person who asked can confirm this. Nothing was changed." };
  if (deps.now() > token.e) return { text: "That request expired after 15 minutes. Ask me again. Nothing was changed." };
  const action = ACTIONS[token.k];
  if (!action) return { text: "That request is no longer valid. Nothing was changed." };

  // Authorization is checked again at click time, not trusted from the card.
  const who = await deps.resolveActor(args.slackUser);
  if (!who.ok) return { text: who.reply };
  if (!mayRun(who.actor, token.k)) return { text: REFUSAL };

  try {
    const current = await action.readCurrent(who.actor, token.t, token.p);
    if (hashValue(current) !== token.h) {
      return {
        text: `This changed after I showed you the card, so I didn't apply it: ${action.describeValue(current)}. Ask me again to see the new state. Nothing was changed.`,
      };
    }
    const res = await action.execute(who.actor, token.t, token.p);
    if (!res.ok) return { text: `Couldn't apply that: ${res.error} Nothing was changed.` };
    const logged = await logSlackChange(who.actor, {
      programId: res.programId,
      resource: res.resource,
      kind: token.k,
      slackUserId: args.slackUser,
      before: res.before,
      after: res.after,
    });
    return { text: logged ? `Done. ${res.summary}` : `Done. ${res.summary} The audit log write failed, so tell Fonz.` };
  } catch (e) {
    console.error("[slack-agent] confirm failed:", e);
    const msg = e instanceof Error && /Not authorized/.test(e.message) ? "You don't have access to that." : "Something went wrong.";
    return { text: `${msg} Nothing was changed.` };
  }
}

// ── Slack transport helpers ─────────────────────────────────────────────────

export async function postReply(
  target: { channel: string; threadTs?: string; user: string },
  reply: Reply,
): Promise<void> {
  const base = { channel: target.channel, text: reply.text, ...(reply.blocks ? { blocks: reply.blocks } : {}) };
  if (reply.ephemeral && target.channel.startsWith("C")) {
    // Channel mention: only the requester sees the card.
    await slackCall("chat.postEphemeral", { body: { ...base, user: target.user, ...(target.threadTs ? { thread_ts: target.threadTs } : {}) } });
    return;
  }
  await slackCall("chat.postMessage", { body: { ...base, ...(target.threadTs ? { thread_ts: target.threadTs } : {}) } });
}

export async function replaceCard(responseUrl: string, text: string): Promise<void> {
  // response_url only accepts Slack-issued https URLs; refuse anything else.
  if (!/^https:\/\/hooks\.slack\.com\//.test(responseUrl)) return;
  await fetch(responseUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ replace_original: true, text, blocks: resultBlocks(text) }),
  });
}
