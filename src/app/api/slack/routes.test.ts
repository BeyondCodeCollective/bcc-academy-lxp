import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { pending, handleMessage, handleConfirm, postReply, replaceCard } = vi.hoisted(() => ({
  pending: [] as (() => Promise<void>)[],
  handleMessage: vi.fn(async (_a: unknown) => ({ text: "hi" })),
  handleConfirm: vi.fn(async (_a: unknown) => ({ text: "Done. ok" })),
  postReply: vi.fn(async (..._a: unknown[]) => {}),
  replaceCard: vi.fn(async (..._a: unknown[]) => {}),
}));
vi.mock("next/server", () => ({ after: (fn: () => Promise<void>) => pending.push(fn) }));
vi.mock("@/lib/slack-agent/handler", () => ({ handleMessage, handleConfirm, postReply, replaceCard }));

import { signSlackBody } from "@/lib/slack-agent/verify";
import { POST as events } from "./events/route";
import { POST as interactions } from "./interactions/route";

const SECRET = "fixture-secret";
const nowTs = () => String(Math.floor(Date.now() / 1000));
function signed(body: string, over: { ts?: string; sig?: string; headers?: Record<string, string> } = {}) {
  const ts = over.ts ?? nowTs();
  return new Request("http://localhost/api/slack", {
    method: "POST",
    body,
    headers: { "x-slack-request-timestamp": ts, "x-slack-signature": over.sig ?? signSlackBody(SECRET, ts, body), ...over.headers },
  });
}
const flush = async () => {
  await Promise.all(pending.splice(0).map((f) => f()));
};
const dm = (extra: object = {}) =>
  JSON.stringify({ type: "event_callback", team_id: "T1", event: { type: "message", channel_type: "im", user: "U1", channel: "D1", text: "hello", ts: "1", ...extra } });

beforeEach(() => {
  vi.stubEnv("SLACK_SIGNING_SECRET", SECRET);
  vi.stubEnv("SLACK_BOT_TOKEN", "xoxb-fixture");
  vi.stubEnv("SLACK_TEAM_ID", "T1");
  vi.stubEnv("SLACK_PROPOSAL_SECRET", "proposal-fixture");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("/api/slack/events", () => {
  it("returns 503 and does nothing when the env vars are missing", async () => {
    vi.stubEnv("SLACK_SIGNING_SECRET", "");
    const res = await events(signed(dm()));
    expect(res.status).toBe(503);
    await flush();
    expect(handleMessage).not.toHaveBeenCalled();
  });

  it.each(["SLACK_TEAM_ID", "SLACK_PROPOSAL_SECRET", "SLACK_BOT_TOKEN"])("returns 503 when %s is missing", async (name) => {
    vi.stubEnv(name, "");
    expect((await events(signed(dm()))).status).toBe(503);
    expect((await interactions(signed("payload=%7B%7D"))).status).toBe(503);
    await flush();
    expect(handleMessage).not.toHaveBeenCalled();
  });

  it("ignores events from another workspace", async () => {
    await events(signed(dm().replace('"T1"', '"T2"')));
    await flush();
    expect(handleMessage).not.toHaveBeenCalled();
  });

  it("rejects a bad signature, a stale timestamp and missing headers with 401", async () => {
    expect((await events(signed(dm(), { sig: "v0=" + "0".repeat(64) }))).status).toBe(401);
    const old = String(Math.floor(Date.now() / 1000) - 600);
    expect((await events(signed(dm(), { ts: old }))).status).toBe(401);
    expect((await events(new Request("http://localhost", { method: "POST", body: dm() }))).status).toBe(401);
    await flush();
    expect(handleMessage).not.toHaveBeenCalled();
  });

  it("answers the url_verification challenge when signed", async () => {
    const res = await events(signed(JSON.stringify({ type: "url_verification", challenge: "abc" })));
    expect(await res.json()).toEqual({ challenge: "abc" });
  });

  it("acks immediately and handles a DM after the response", async () => {
    const res = await events(signed(dm()));
    expect(res.status).toBe(200);
    expect(handleMessage).not.toHaveBeenCalled(); // work is deferred
    await flush();
    expect(handleMessage).toHaveBeenCalledWith({ slackUser: "U1", text: "hello" });
    expect(postReply).toHaveBeenCalled();
  });

  it("ignores bot messages, edits and Slack retries", async () => {
    await events(signed(dm({ bot_id: "B1" })));
    await events(signed(dm({ subtype: "message_changed" })));
    await events(signed(dm(), { headers: { "x-slack-retry-num": "1" } }));
    await flush();
    expect(handleMessage).not.toHaveBeenCalled();
  });

  it("strips the mention and replies in thread for app_mention", async () => {
    const body = JSON.stringify({ type: "event_callback", team_id: "T1", event: { type: "app_mention", user: "U1", channel: "C1", text: "<@UBOT> do it", ts: "9" } });
    await events(signed(body));
    await flush();
    expect(handleMessage).toHaveBeenCalledWith({ slackUser: "U1", text: "do it" });
    expect(postReply).toHaveBeenCalledWith({ channel: "C1", user: "U1", threadTs: "9" }, expect.anything());
  });
});

describe("/api/slack/interactions", () => {
  const form = (action_id: string, value = "tok") =>
    "payload=" +
    encodeURIComponent(
      JSON.stringify({ type: "block_actions", team: { id: "T1" }, user: { id: "U1" }, response_url: "https://hooks.slack.com/actions/x", actions: [{ action_id, value }] }),
    );

  it("returns 503 without env and 401 on a bad signature", async () => {
    expect((await interactions(signed(form("slack_agent_confirm"), { sig: "v0=bad" }))).status).toBe(401);
    vi.stubEnv("SLACK_BOT_TOKEN", "");
    expect((await interactions(signed(form("slack_agent_confirm")))).status).toBe(503);
  });

  it("confirms after the ack and replaces the card", async () => {
    const res = await interactions(signed(form("slack_agent_confirm")));
    expect(res.status).toBe(200);
    expect(handleConfirm).not.toHaveBeenCalled();
    await flush();
    expect(handleConfirm).toHaveBeenCalledWith({ slackUser: "U1", value: "tok" });
    expect(replaceCard).toHaveBeenCalledWith("https://hooks.slack.com/actions/x", "Done. ok");
  });

  it("cancel never reaches the confirm handler", async () => {
    await interactions(signed(form("slack_agent_cancel")));
    await flush();
    expect(handleConfirm).not.toHaveBeenCalled();
    expect(replaceCard).toHaveBeenCalledWith(expect.any(String), expect.stringMatching(/Cancelled/));
  });
});
