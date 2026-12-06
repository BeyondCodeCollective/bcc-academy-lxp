// The confirm card and the token that rides on its Confirm button. The token
// carries the resolved target, the proposed value and a hash of the value the
// card showed. Slack signs the click, so it can't be forged or edited, and the
// handler re-checks who clicked and that it hasn't expired.

import { createHash } from "node:crypto";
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
};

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
  };
  const s = JSON.stringify(token);
  return s.length <= MAX_TOKEN ? s : null;
}

export function decodeToken(raw: string): Token | null {
  try {
    const t = JSON.parse(raw) as Token;
    if (t?.v !== 1 || typeof t.k !== "string" || typeof t.u !== "string" || typeof t.e !== "number") return null;
    return t;
  } catch {
    return null;
  }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const clip = (s: string, n = 1400) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function cardBlocks(proposal: Proposal, token: string) {
  return [
    { type: "header", text: { type: "plain_text", text: clip(proposal.title, 140) } },
    ...proposal.rows.flatMap((r) => [
      { type: "section", text: { type: "mrkdwn", text: `*${esc(r.label)}*\nNow: ${esc(clip(r.current))}\nNew: *${esc(clip(r.next))}*` } },
    ]),
    ...(proposal.note ? [{ type: "context", elements: [{ type: "mrkdwn", text: esc(proposal.note) }] }] : []),
    {
      type: "actions",
      elements: [
        { type: "button", style: "primary", action_id: CONFIRM_ID, text: { type: "plain_text", text: "Confirm" }, value: token },
        { type: "button", action_id: CANCEL_ID, text: { type: "plain_text", text: "Cancel" }, value: "cancel" },
      ],
    },
  ];
}

export function cardFallbackText(proposal: Proposal): string {
  return `${proposal.title}: confirm this change?`;
}

/** A plain one-section message that replaces a card after Confirm, Cancel or a refusal. */
export function resultBlocks(text: string) {
  return [{ type: "section", text: { type: "mrkdwn", text: esc(text) } }];
}
