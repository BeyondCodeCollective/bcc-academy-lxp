// The confirm card and the token that rides on its Confirm button. The token
// carries the resolved target, the proposed value and a hash of the value the
// card showed. Slack signs the click, and the token carries its own HMAC under
// SLACK_PROPOSAL_SECRET (separate from the Slack signing secret), so a leaked
// signing secret cannot mint a proposal. The nonce `n` is the audit claim id:
// the confirm handler inserts it before executing, so a card runs once.

import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { ActionKind, Proposal } from "./types";

export const CONFIRM_ID = "slack_agent_confirm";
export const CANCEL_ID = "slack_agent_cancel";
export const PROPOSAL_TTL_MS = 15 * 60 * 1000;
/** Slack caps a button value at 2000 characters. */
const MAX_TOKEN = 1900;

export type Token = {
  v: 1;
  k: ActionKind;
  /** Slack user who asked; only they may confirm. */
  u: string;
  t: Record<string, unknown>;
  p: Record<string, unknown>;
  /** Hash of the value the card displayed. */
  h: string;
  /** Expires at, epoch ms. */
  e: number;
  /** Nonce, also the claim id in the audit log. */
  n: string;
};

const secret = () => process.env.SLACK_PROPOSAL_SECRET || null;
const sign = (payload: string, key: string) => createHmac("sha256", key).update(payload).digest("base64url");

export function hashValue(v: unknown): string {
  return createHash("sha256").update(JSON.stringify(v ?? null)).digest("hex").slice(0, 16);
}

export function encodeToken(proposal: Proposal, slackUser: string, now = Date.now()): string | null {
  const token: Token = {
    v: 1,
    k: proposal.kind,
    u: slackUser,
    t: proposal.target,
    p: proposal.proposed,
    h: hashValue(proposal.before),
    e: now + PROPOSAL_TTL_MS,
    n: randomUUID(),
  };
  const key = secret();
  if (!key) throw new Error("SLACK_PROPOSAL_SECRET is not set");
  const body = JSON.stringify(token);
  const s = `${body}.${sign(body, key)}`;
  return s.length <= MAX_TOKEN ? s : null;
}

export function decodeToken(raw: string): Token | null {
  const key = secret();
  const dot = raw.lastIndexOf(".");
  if (!key || dot < 0) return null;
  const body = raw.slice(0, dot);
  const given = Buffer.from(raw.slice(dot + 1));
  const want = Buffer.from(sign(body, key));
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
  try {
    const t = JSON.parse(body) as Token;
    if (t?.v !== 1 || typeof t.k !== "string" || typeof t.u !== "string" || typeof t.e !== "number" || typeof t.n !== "string") return null;
    return t;
  } catch {
    return null;
  }
}

const clip = (s: string, n = 1400) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** Values (course names, learner text, emails) go in plain_text so Slack never
 *  interprets *, _, ~, backticks, links or @mentions inside them. */
const plain = (text: string) => ({ type: "plain_text", text, emoji: false });

export function cardBlocks(proposal: Proposal, token: string) {
  return [
    { type: "header", text: plain(clip(`GFX: ${proposal.title}`, 140)) },
    ...proposal.rows.flatMap((r) => [
      { type: "section", text: plain(`${clip(r.label, 100)}\nNow: ${clip(r.current)}\nNew: ${clip(r.next)}`) },
    ]),
    ...(proposal.note ? [{ type: "context", elements: [plain(proposal.note)] }] : []),
    {
      type: "actions",
      elements: [
        { type: "button", style: "primary", action_id: CONFIRM_ID, text: plain("Confirm"), value: token },
        { type: "button", action_id: CANCEL_ID, text: plain("Cancel"), value: "cancel" },
      ],
    },
  ];
}

export function cardFallbackText(proposal: Proposal): string {
  return `GFX: ${proposal.title}. Confirm this change?`;
}

/** A plain one-section message that replaces a card after Confirm, Cancel or a refusal. */
export function resultBlocks(text: string) {
  return [{ type: "section", text: plain(clip(text, 2900)) }];
}
