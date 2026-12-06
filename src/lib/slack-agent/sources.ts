// Read-only live sources for GFX's `ask` intent, plus the one reversible write
// `capture` makes (a draft card in the board's Inbox). Everything is fetched
// with GITHUB_PROJECT_TOKEN (read scope for `ask`; the project write scope is
// only needed by `capture`). A missing token or a failed call returns a plain
// sentence instead of throwing, so the handler can reply in one line.

import type { Svc } from "./types";

const OWNER = "BeyondCodeCollective";
const REPO = "bcc-academy-lxp";
const BOARD_NUMBER = 1;
export const BOARD_URL = `https://github.com/users/${OWNER}/projects/${BOARD_NUMBER}`;

export const NO_TOKEN = "I can't read GitHub yet: GITHUB_PROJECT_TOKEN isn't set on the server. Ask an admin to add it in Vercel.";

export type Sources = {
  board(): Promise<string>;
  prs(): Promise<string>;
  deploy(): Promise<string>;
  health(svc: Svc): Promise<string>;
  /** Draft card in the board Inbox. Returns the reply text. */
  capture(title: string, note: string): Promise<string>;
};

const token = () => process.env.GITHUB_PROJECT_TOKEN || "";

async function gh<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token()}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`GitHub ${res.status} on ${path.split("?")[0]}`);
  return (await res.json()) as T;
}

async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const out = await gh<{ data?: T; errors?: { message: string }[] }>("/graphql", {
    method: "POST",
    body: JSON.stringify({ query, variables }),
  });
  if (out.errors?.length || !out.data) throw new Error(out.errors?.[0]?.message ?? "GraphQL returned no data");
  return out.data;
}

const FAILED = "GitHub didn't answer just now. Try again in a minute.";
const list = (items: string[]) => items.join("; ");

type BoardItem = {
  id: string;
  status: { name: string } | null;
  content: { title?: string; number?: number } | null;
};

const PROJECT_QUERY = `query($o:String!,$n:Int!){user(login:$o){projectV2(number:$n){
  id
  field(name:"Status"){... on ProjectV2SingleSelectField{id options{id name}}}
  items(first:100){nodes{id status:fieldValueByName(name:"Status"){... on ProjectV2ItemFieldSingleSelectValue{name}}
    content{... on Issue{title number} ... on PullRequest{title number} ... on DraftIssue{title}}}}}}}`;

type ProjectData = {
  user: { projectV2: { id: string; field: { id: string; options: { id: string; name: string }[] } | null; items: { nodes: BoardItem[] } } };
};

export const liveSources: Sources = {
  async board() {
    if (!token()) return NO_TOKEN;
    try {
      const data = await gql<ProjectData>(PROJECT_QUERY, { o: OWNER, n: BOARD_NUMBER });
      const items = data.user.projectV2.items.nodes;
      const by = (s: string) => items.filter((i) => (i.status?.name ?? "No status") === s);
      const show = (s: string) => {
        const rows = by(s);
        if (!rows.length) return `${s}: none.`;
        const names = rows.slice(0, 5).map((i) => `${i.content?.number ? `#${i.content.number} ` : ""}${i.content?.title ?? "untitled"}`);
        return `${s} (${rows.length}): ${list(names)}${rows.length > 5 ? `, and ${rows.length - 5} more` : ""}.`;
      };
      return `${show("Needs you")}\n${show("In progress")}\n${show("Inbox")}\nBoard: ${BOARD_URL}`;
    } catch (e) {
      console.error("[gfx] board failed:", e);
      return FAILED;
    }
  },

  async prs() {
    if (!token()) return NO_TOKEN;
    try {
      const prs = await gh<{ number: number; title: string; draft: boolean; head: { sha: string } }[]>(
        `/repos/${OWNER}/${REPO}/pulls?state=open&per_page=8`,
      );
      if (!prs.length) return "No open pull requests.";
      const lines = await Promise.all(
        prs.map(async (p) => {
          const runs = await gh<{ check_runs: { name: string; status: string; conclusion: string | null }[] }>(
            `/repos/${OWNER}/${REPO}/commits/${p.head.sha}/check-runs?per_page=50`,
          ).catch(() => null);
          // "smoke" is non-required and usually red (project gotcha), so it never counts as failing.
          const real = runs?.check_runs.filter((c) => c.name !== "smoke") ?? [];
          const failing = real.filter((c) => ["failure", "timed_out", "cancelled"].includes(c.conclusion ?? "")).length;
          const pending = real.filter((c) => c.status !== "completed").length;
          const state = !runs ? "checks unknown" : failing ? `${failing} failing` : pending ? "checks running" : "checks green";
          return `#${p.number} ${p.title}${p.draft ? " (draft)" : ""}, ${state}`;
        }),
      );
      return `Open pull requests (${prs.length}): ${list(lines)}.`;
    } catch (e) {
      console.error("[gfx] prs failed:", e);
      return FAILED;
    }
  },

  async deploy() {
    if (!token()) return NO_TOKEN;
    try {
      const deps = await gh<{ id: number; sha: string; created_at: string }[]>(
        `/repos/${OWNER}/${REPO}/deployments?environment=Production&per_page=1`,
      );
      if (!deps[0]) return "I found no production deployments on GitHub.";
      const st = await gh<{ state: string; created_at: string }[]>(`/repos/${OWNER}/${REPO}/deployments/${deps[0].id}/statuses?per_page=1`);
      const when = new Date(st[0]?.created_at ?? deps[0].created_at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
      return `Latest production deployment (${deps[0].sha.slice(0, 7)}): ${st[0]?.state ?? "unknown"}, as of ${when} Eastern.`;
    } catch (e) {
      console.error("[gfx] deploy failed:", e);
      return FAILED;
    }
  },

  async health(svc) {
    try {
      // Loaded on demand: the checks module is heavy and server-only.
      const { runSentinelChecks } = await import("@/lib/sentinel/checks");
      const findings = await runSentinelChecks(svc);
      if (!findings.length) return "Platform health: Sentinel found nothing wrong on its latest checks.";
      const n = (s: string) => findings.filter((f) => f.severity === s).length;
      const top = findings.slice(0, 3).map((f) => f.message);
      return `Platform health: ${n("high")} high, ${n("medium")} medium, ${n("low")} low. Top items: ${list(top)}.`;
    } catch (e) {
      console.error("[gfx] health failed:", e);
      return "I couldn't run the platform health checks just now.";
    }
  },

  async capture(title, note) {
    if (!token()) return NO_TOKEN;
    try {
      const data = await gql<ProjectData>(PROJECT_QUERY, { o: OWNER, n: BOARD_NUMBER });
      const project = data.user.projectV2;
      const added = await gql<{ addProjectV2DraftIssue: { projectItem: { id: string } } }>(
        `mutation($p:ID!,$t:String!,$b:String){addProjectV2DraftIssue(input:{projectId:$p,title:$t,body:$b}){projectItem{id}}}`,
        { p: project.id, t: title, b: note },
      );
      const inbox = project.field?.options.find((o) => o.name === "Inbox");
      if (project.field && inbox) {
        await gql(
          `mutation($p:ID!,$i:ID!,$f:ID!,$o:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$o}}){projectV2Item{id}}}`,
          { p: project.id, i: added.addProjectV2DraftIssue.projectItem.id, f: project.field.id, o: inbox.id },
        );
      }
      return `Added to the board${inbox ? " Inbox" : ""}: "${title}". ${BOARD_URL}\nThe local coordinator picks it up from there.`;
    } catch (e) {
      console.error("[gfx] capture failed:", e);
      return "I couldn't add that to the board, so nothing was queued. Try again, or add it by hand.";
    }
  },
};
