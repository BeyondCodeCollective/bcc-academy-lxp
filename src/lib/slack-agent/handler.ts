// The two flows. handleMessage: text in, confirm card (or a question) out, and
// NOTHING written. handleConfirm: re-check everything, re-read the live value,
// refuse if it moved, otherwise execute through the shared core and audit-log.

import { slackCall } from "@/lib/slack";
import { ACTIONS } from "./actions";
import { claimChange, finalizeChange, logRead } from "./audit";
import { runRead } from "./reads";
import { mayRun, REFUSAL, resolveSlackActor, type ActorResult } from "./authz";
import {
  cardBlocks,
  cardFallbackText,
  decodeToken,
  type Token,
  encodeToken,
  hashValue,
  resultBlocks,
} from "./proposal";
import { liveSources, type Sources } from "./sources";
import { understandMessage } from "./understand";
import { hasCapability } from "@/lib/roles";
import type { Intent, Prepared, SlackActor } from "./types";

export type Reply = { text: string; blocks?: unknown[]; ephemeral?: boolean; /** Extra messages for long lists, sent the same private way. */ followUps?: string[] };

export type Deps = {
  resolveActor: (slackUserId: string) => Promise<ActorResult>;
  understand: (text: string, today: string) => Promise<Intent>;
  now: () => number;
  sources: Sources;
};

export const defaultDeps: Deps = {
  resolveActor: resolveSlackActor,
  understand: understandMessage,
  now: () => Date.now(),
  sources: liveSources,
};

export const todayEastern = (now: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(now));

const UNSUPPORTED =
  "I'm GFX. I can answer questions about the board, open PRs, deploys and platform health, queue work on the board, and make confirmed changes (session dates, announcements, allowlists, landing copy, new draft courses and events, publishing, enrollments).\nI can't run code or touch repos from here: say \"start work on ...\" and I'll queue it for the local coordinator.";
const CANNOT_RUN =
  "I can't run code or touch repos from here. Say \"start work on ...\" and I'll queue it on the board for the local coordinator.";
const MASTER_ONLY_CAPTURE = "Only the BCC Academy owners can queue work on the board. I can still answer questions about it.";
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
  if (intent.action === "ask") return answerAsk(who.actor, intent, deps);
  if (intent.action === "read") return runReadIntent(who.actor, intent, deps, args.slackUser);
  if (intent.action === "capture") return runCapture(who.actor, intent, deps);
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

/** Read-only. Never writes anything and never needs the Confirm card. */
async function answerAsk(actor: SlackActor, intent: Intent, deps: Deps): Promise<Reply> {
  // Non-master staff (only reachable if ALLOW_NON_MASTER is on) need admin-panel access.
  if (!actor.isMaster && !hasCapability(actor.role, "access_admin_panel")) return { text: REFUSAL };
  const s = deps.sources;
  const topic = intent.topic ?? "overview";
  if (topic === "board") return { text: await s.board() };
  if (topic === "prs") return { text: await s.prs() };
  if (topic === "deploy") return { text: await s.deploy() };
  // Platform health reads the whole database through the service client, so it stays master-only.
  if (topic === "health") return { text: actor.isMaster ? await s.health(actor.svc) : REFUSAL };
  const parts = await Promise.all([s.board(), s.prs(), s.deploy(), actor.isMaster ? s.health(actor.svc) : Promise.resolve("")]);
  return { text: parts.filter(Boolean).join("\n\n") };
}

/** Read-only checks: master only (they can show learner data). Logged to admin_access_log. */
async function runReadIntent(actor: SlackActor, intent: Intent, deps: Deps, slackUser: string): Promise<Reply> {
  if (!actor.isMaster) return { text: REFUSAL };
  let res;
  try {
    res = await runRead(actor.svc, intent, todayEastern(deps.now()), () => deps.sources.health(actor.svc));
  } catch (e) {
    console.error("[slack-agent] read failed:", e);
    return { text: "I couldn't read that just now. Nothing was changed. Try again in a minute, or use the admin." };
  }
  if (!res.ok) return { text: res.text, ephemeral: true };
  // The help text carries no data, so it is not logged. Anything else is logged
  // before the answer leaves; if the log fails the answer is withheld.
  if (intent.read !== "help" && intent.read) {
    const logged = await logRead(actor, { kind: intent.read, resource: res.resource, programId: res.programId, rows: res.rows, slackUserId: slackUser });
    if (!logged) return { text: "I couldn't write the audit record first, so I didn't show that. Try again in a minute, or use the admin.", ephemeral: true };
  }
  return { text: res.text, ephemeral: true, ...(res.followUps ? { followUps: res.followUps } : {}) };
}

/** Reversible: adds one draft card to the board Inbox. Master tier only. */
async function runCapture(actor: SlackActor, intent: Intent, deps: Deps): Promise<Reply> {
  if (!actor.isMaster) return { text: MASTER_ONLY_CAPTURE };
  const title = (intent.title ?? "").trim().slice(0, 120);
  if (!title) return { text: intent.clarification || CANNOT_RUN };
  const note = `Queued from Slack by ${actor.email} on ${todayEastern(deps.now())}.`;
  return { text: await deps.sources.capture(title, note) };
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
  if (!ACTIONS[token.k]) return { text: "That request is no longer valid. Nothing was changed." };

  // Authorization is checked again at click time, not trusted from the card.
  const who = await deps.resolveActor(args.slackUser);
  if (!who.ok) return { text: who.reply };
  if (!mayRun(who.actor, token.k)) return { text: REFUSAL };

  return { text: await runConfirmed(who.actor, token, args.slackUser, "slack") };
}

/**
 * Steps 1 to 3 of a confirm: re-read, stale check, audit claim, execute, finalize.
 * Shared by the Slack button and the web edit chat. The caller has already
 * checked the token, who clicked it and mayRun. Returns the text to show.
 */
export async function runConfirmed(actor: SlackActor, token: Token, userRef: string, via: "slack" | "web"): Promise<string> {
  const action = ACTIONS[token.k];
  // Phase 1, read only: nothing has been written, so "Nothing was changed" is true here.
  let current: unknown;
  try {
    current = await action.readCurrent(actor, token.t, token.p);
  } catch (e) {
    console.error("[slack-agent] confirm read failed:", e);
    const msg = e instanceof Error && /Not authorized/.test(e.message) ? "You don't have access to that." : "Something went wrong.";
    return `${msg} Nothing was changed.`;
  }
  if (hashValue(current) !== token.h) {
    return `This changed after I showed you the card, so I didn't apply it: ${action.describeValue(current)}. Ask me again to see the new state. Nothing was changed.`;
  }

  // Phase 2, claim: the audit row is inserted BEFORE executing. The unique index
  // on its claim id means two simultaneous clicks produce exactly one execution.
  const entry = {
    claimId: token.n,
    programId: (token.t.programId as string | null | undefined) ?? null,
    kind: token.k,
    resource: `slack:${token.k}:${action.resourceFor(token.t)}`,
    slackUserId: userRef,
    via,
    before: current,
  };
  const claim = await claimChange(actor, entry);
  if (claim === "duplicate") {
    return "This request was already confirmed, so I didn't run it a second time.";
  }
  if (claim === "error") {
    return "I couldn't write the audit record first, so I didn't apply anything. Nothing was changed. Try again in a minute, or use the admin.";
  }

  // Phase 3, execute. From here on "Nothing was changed" is only said when the
  // action itself reports it refused before writing.
  let res: Awaited<ReturnType<typeof action.execute>>;
  try {
    res = await action.execute(actor, token.t, token.p);
  } catch (e) {
    console.error("[slack-agent] execute threw:", e);
    const logged = await finalizeChange(actor, entry, {
      status: "partial",
      rowCount: null,
      error: e instanceof Error ? e.message : String(e),
    });
    return `Something went wrong while applying this, and it may have gone through in full, in part, or not at all. Check ${action.resourceFor(token.t)} in the admin before asking me again.${logged ? "" : " The audit log update also failed, so tell an admin."}`;
  }
  if (!res.ok) {
    const logged = await finalizeChange(actor, entry, {
      status: "failed",
      rowCount: 0,
      error: res.error,
    });
    return `Couldn't apply that: ${res.error}${res.notWritten ? " Nothing was changed." : ""}${logged ? "" : " The audit log update failed, so tell an admin."}`;
  }
  const logged = await finalizeChange(actor, entry, { status: "ok", rowCount: res.rowCount, after: res.after });
  return logged ? `Done. ${res.summary}` : `Done. ${res.summary} The audit log update failed, so tell an admin.`;
}

// ── Slack transport helpers ─────────────────────────────────────────────────

export async function postReply(
  target: { channel: string; threadTs?: string; user: string },
  reply: Reply,
): Promise<void> {
  await postOne(target, reply);
  // Long lists continue in further messages with the same privacy as the first.
  for (const text of reply.followUps ?? []) await postOne(target, { text, ephemeral: reply.ephemeral });
}

async function postOne(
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
