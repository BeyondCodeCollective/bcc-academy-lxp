// The two flows. handleMessage: text in, confirm card (or a question) out, and
// NOTHING written. handleConfirm: re-check everything, re-read the live value,
// refuse if it moved, otherwise execute through the shared core and audit-log.

import { slackCall } from "@/lib/slack";
import { ACTIONS } from "./actions";
import { claimChange, finalizeChange } from "./audit";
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

  // Phase 1, read only: nothing has been written, so "Nothing was changed" is true here.
  let current: unknown;
  try {
    current = await action.readCurrent(who.actor, token.t, token.p);
  } catch (e) {
    console.error("[slack-agent] confirm read failed:", e);
    const msg = e instanceof Error && /Not authorized/.test(e.message) ? "You don't have access to that." : "Something went wrong.";
    return { text: `${msg} Nothing was changed.` };
  }
  if (hashValue(current) !== token.h) {
    return {
      text: `This changed after I showed you the card, so I didn't apply it: ${action.describeValue(current)}. Ask me again to see the new state. Nothing was changed.`,
    };
  }

  // Phase 2, claim: the audit row is inserted BEFORE executing. The unique index
  // on its claim id means two simultaneous clicks produce exactly one execution.
  const entry = {
    claimId: token.n,
    programId: (token.t.programId as string | null | undefined) ?? null,
    kind: token.k,
    resource: `slack:${token.k}:${action.resourceFor(token.t)}`,
    slackUserId: args.slackUser,
    before: current,
  };
  const claim = await claimChange(who.actor, entry);
  if (claim === "duplicate") {
    return { text: "This request was already confirmed, so I didn't run it a second time." };
  }
  if (claim === "error") {
    return { text: "I couldn't write the audit record first, so I didn't apply anything. Nothing was changed. Try again in a minute, or use the admin." };
  }

  // Phase 3, execute. From here on "Nothing was changed" is only said when the
  // action itself reports it refused before writing.
  let res: Awaited<ReturnType<typeof action.execute>>;
  try {
    res = await action.execute(who.actor, token.t, token.p);
  } catch (e) {
    console.error("[slack-agent] execute threw:", e);
    const logged = await finalizeChange(who.actor, entry, {
      status: "partial",
      rowCount: null,
      error: e instanceof Error ? e.message : String(e),
    });
    return {
      text: `Something went wrong while applying this, and it may have gone through in full, in part, or not at all. Check ${action.resourceFor(token.t)} in the admin before asking me again.${logged ? "" : " The audit log update also failed, so tell an admin."}`,
    };
  }
  if (!res.ok) {
    const logged = await finalizeChange(who.actor, entry, {
      status: "failed",
      rowCount: 0,
      error: res.error,
    });
    return {
      text: `Couldn't apply that: ${res.error}${res.notWritten ? " Nothing was changed." : ""}${logged ? "" : " The audit log update failed, so tell an admin."}`,
    };
  }
  const logged = await finalizeChange(who.actor, entry, { status: "ok", rowCount: res.rowCount, after: res.after });
  return { text: logged ? `Done. ${res.summary}` : `Done. ${res.summary} The audit log update failed, so tell an admin.` };
}

// ── Slack transport helpers ─────────────────────────────────────────────────

export async function postReply(
  target: { channel: string; threadTs?: string; user: string },
  reply: Reply,
): Promise<void> {
  const base = { channel: target.channel, text: reply.text, ...(reply.blocks ? { blocks: reply.blocks } : {}) };
  if (reply.ephemeral && !target.channel.startsWith("D")) {
    // Anything that is not a one-to-one DM (channels, group DMs): only the requester sees the card.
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
