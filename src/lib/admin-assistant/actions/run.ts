import type { SupabaseClient } from "@supabase/supabase-js";
import { hashValue } from "@/lib/slack-agent/proposal";
import { hasCapability } from "@/lib/roles";
import { WEB_DEFS } from "./registry";
import { BULK_LIMIT, PROPOSAL_TTL_MS, RUNNING_STALE_MS, SECOND_CONFIRM_WINDOW_MS, UNDO_WINDOW_MS, type CardRow, type Proposal, type UndoSpec, type WebActor, type WebKind } from "./types";

// Propose, confirm, cancel, undo. The only way a change happens: a stored
// proposal row, then a person's click that carries nothing but the row id.

export type ActionCard = {
  id: string;
  kind: WebKind;
  title: string;
  rows: CardRow[];
  note?: string;
  people?: string[];
  rowCount: number;
  needsSecondConfirm: boolean;
  irreversible: boolean;
  expiresAt: string;
};

export type RunScope = {
  svc: SupabaseClient;
  actor: WebActor;
  /** Programs the request's host resolved to, never taken from the body. */
  scopeProgramIds: string[];
};

export type RunResult =
  | { ok: true; status: "executed" | "undone" | "cancelled"; message: string; canUndo: boolean }
  | { ok: false; status: "needs_second_confirm" | "refused" | "failed"; message: string };

type Row = {
  id: string;
  actor_id: string;
  program_id: string | null;
  kind: WebKind;
  status: string;
  title: string;
  target: Record<string, unknown>;
  payload: Record<string, unknown>;
  card: { rows?: CardRow[]; note?: string; people?: string[]; irreversible?: boolean };
  row_count: number;
  needs_second_confirm: boolean;
  before_hash: string | null;
  before: unknown;
  error?: string | null;
  undo: UndoSpec | null;
  executed_at: string | null;
  expires_at: string;
  confirmed_at: string | null;
  first_confirmed_at: string | null;
  after_hash: string | null;
};

const COLS = "id, actor_id, program_id, kind, status, title, target, payload, card, row_count, needs_second_confirm, before_hash, before, undo, executed_at, expires_at, confirmed_at, first_confirmed_at, after_hash";

const REFUSE = (message: string): RunResult => ({ ok: false, status: "refused", message });

export const mayRunKind = (actor: WebActor, kind: WebKind) => actor.isMaster || hasCapability(actor.role, WEB_DEFS[kind].capability);

/** Store a proposal. The model path calls this and nothing else that writes. */
export async function storeProposal(svc: SupabaseClient, actorId: string, p: Proposal): Promise<ActionCard | null> {
  const expiresAt = new Date(Date.now() + PROPOSAL_TTL_MS).toISOString();
  const needs = p.rowCount > BULK_LIMIT;
  const { data, error } = await svc
    .from("admin_assistant_actions")
    .insert({
      actor_id: actorId,
      program_id: p.programId,
      kind: p.kind,
      title: p.title,
      target: p.target,
      payload: p.proposed,
      card: { rows: p.rows, note: p.note, people: p.people, irreversible: p.irreversible === true },
      row_count: p.rowCount,
      needs_second_confirm: needs,
      before_hash: hashValue(p.before),
      before: p.before ?? null,
      expires_at: expiresAt,
    })
    .select("id")
    .single();
  if (error || !data) {
    console.error("[ask-lxp] proposal insert failed", error?.message);
    return null;
  }
  return {
    id: (data as { id: string }).id,
    kind: p.kind,
    title: p.title,
    rows: p.rows,
    note: p.note,
    people: p.people,
    rowCount: p.rowCount,
    needsSecondConfirm: needs,
    irreversible: p.irreversible === true,
    expiresAt,
  };
}

async function load(scope: RunScope, id: string): Promise<Row | null> {
  const { data } = await scope.svc.from("admin_assistant_actions").select(COLS).eq("id", id).eq("actor_id", scope.actor.userId).maybeSingle();
  const row = (data as Row | null) ?? null;
  // A confirm that timed out mid-run leaves "running" behind. After a few minutes
  // nobody is still waiting on it: call it failed-unknown so the card says so.
  if (row?.status === "running" && row.confirmed_at && Date.now() - new Date(row.confirmed_at).getTime() > RUNNING_STALE_MS) {
    await scope.svc.from("admin_assistant_actions").update({ status: "failed", error: "timed out, outcome unknown" }).eq("id", id).eq("status", "running");
    row.status = "failed";
    row.error = "timed out, outcome unknown";
  }
  return row;
}

/** State right after a change, as the undo reads it. Null when it can't be read. */
async function snapshotAfter(scope: RunScope, spec: UndoSpec | null): Promise<string | null> {
  if (!spec || !WEB_DEFS[spec.kind]) return null;
  try {
    return hashValue(await WEB_DEFS[spec.kind].readCurrent(scope.actor, spec.target, spec.proposed));
  } catch {
    return null;
  }
}

/** Same gates for confirm and undo: capability, and the request's own scope. */
function gate(scope: RunScope, row: Row, kind: WebKind): RunResult | null {
  if (!WEB_DEFS[kind]) return REFUSE("I don't know that action.");
  if (!mayRunKind(scope.actor, kind)) return REFUSE("You don't have access to do that. Nothing was changed.");
  const programId = (row.target.programId as string | null | undefined) ?? row.program_id;
  if (!programId || !scope.scopeProgramIds.includes(programId)) return REFUSE("That belongs to another program, so I can't run it from here. Nothing was changed.");
  return null;
}

export async function confirmProposal(scope: RunScope, id: string): Promise<RunResult> {
  const row = await load(scope, id);
  if (!row) return REFUSE("I can't find that card. Ask me again.");
  if (row.status !== "proposed") {
    if (row.status === "failed" && row.error?.startsWith("timed out")) {
      return REFUSE(`This took too long and I can't tell whether it finished. It may have gone through in full, in part, or not at all. Check ${WEB_DEFS[row.kind]?.resourceFor(row.target) ?? "the admin"} before asking me again.`);
    }
    return REFUSE(row.status === "executed" || row.status === "running" ? "This was already confirmed, so I didn't run it a second time." : `This card is ${row.status} and can't be confirmed now.`);
  }
  const g = gate(scope, row, row.kind);
  if (g) return g;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await scope.svc.from("admin_assistant_actions").update({ status: "expired" }).eq("id", id).eq("status", "proposed");
    return REFUSE("This card expired. Ask me again to get a fresh one. Nothing was changed.");
  }
  if (row.needs_second_confirm) {
    // The first click is recorded here, on the row. A second click counts only if
    // it follows a recent first one; nothing the browser sends can skip the step.
    const first = row.first_confirmed_at ? new Date(row.first_confirmed_at).getTime() : 0;
    if (!first || Date.now() - first > SECOND_CONFIRM_WINDOW_MS) {
      await scope.svc.from("admin_assistant_actions").update({ first_confirmed_at: new Date().toISOString() }).eq("id", id).eq("status", "proposed");
      return { ok: false, status: "needs_second_confirm", message: `This changes ${row.row_count} rows. Confirm once more to run it.` };
    }
  }

  const def = WEB_DEFS[row.kind];
  let current: unknown;
  try {
    current = await def.readCurrent(scope.actor, row.target, row.payload);
  } catch (e) {
    console.error("[ask-lxp] confirm read failed", e);
    return REFUSE("Something went wrong checking the current state. Nothing was changed.");
  }
  if (hashValue(current) !== row.before_hash) {
    await scope.svc.from("admin_assistant_actions").update({ status: "cancelled", error: "stale" }).eq("id", id).eq("status", "proposed");
    return REFUSE(`This changed after I showed you the card: ${def.describeValue(current)}. Ask me again to see the new state. Nothing was changed.`);
  }

  // Claim: only one click can move proposed to running, so a double click runs once.
  const { data: claimed } = await scope.svc
    .from("admin_assistant_actions")
    .update({ status: "running", confirmed_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "proposed")
    .select("id");
  if (!claimed || claimed.length === 0) return REFUSE("This was already confirmed, so I didn't run it a second time.");

  let res: Awaited<ReturnType<typeof def.execute>>;
  try {
    res = await def.execute(scope.actor, row.target, row.payload);
  } catch (e) {
    console.error("[ask-lxp] execute threw", e);
    await scope.svc.from("admin_assistant_actions").update({ status: "failed", error: e instanceof Error ? e.message : String(e) }).eq("id", id);
    return { ok: false, status: "failed", message: `Something went wrong while applying this, and it may have gone through in full, in part, or not at all. Check ${def.resourceFor(row.target)} in the admin before asking me again.` };
  }
  if (!res.ok) {
    await scope.svc.from("admin_assistant_actions").update({ status: "failed", error: res.error }).eq("id", id);
    return { ok: false, status: "failed", message: `Couldn't apply that: ${res.error}${res.notWritten ? " Nothing was changed." : ""}` };
  }
  const undo = def.undo(row.target, row.payload, res, row.before);
  const failures = failuresOf(res.after);
  await scope.svc
    .from("admin_assistant_actions")
    .update({
      status: "executed",
      executed_at: new Date().toISOString(),
      after: res.after ?? null,
      summary: res.summary,
      undo,
      row_count: res.rowCount,
      after_hash: await snapshotAfter(scope, undo),
      partial_failures: failures.length ? failures : null,
    })
    .eq("id", id);
  return { ok: true, status: "executed", message: failures.length ? `${res.summary} ${failureText(failures)}` : res.summary, canUndo: !!undo };
}

type Failure = { id: string; email?: string; error: string };
export const failureText = (f: Failure[]) => `Could not change: ${f.slice(0, 5).map((x) => `${x.email ?? x.id} (${x.error})`).join(", ")}${f.length > 5 ? `, and ${f.length - 5} more` : ""}.`;
const failuresOf = (after: unknown): Failure[] => {
  const f = (after as { failures?: Failure[] } | null)?.failures;
  return Array.isArray(f) ? f : [];
};

export async function cancelProposal(scope: RunScope, id: string): Promise<RunResult> {
  const { data } = await scope.svc
    .from("admin_assistant_actions")
    .update({ status: "cancelled" })
    .eq("id", id)
    .eq("actor_id", scope.actor.userId)
    .eq("status", "proposed")
    .select("id");
  if (!data || data.length === 0) return REFUSE("That card is no longer waiting. Nothing was changed.");
  return { ok: true, status: "cancelled", message: "Cancelled. Nothing was changed.", canUndo: false };
}

export async function undoProposal(scope: RunScope, id: string): Promise<RunResult> {
  const row = await load(scope, id);
  if (!row) return REFUSE("I can't find that change.");
  if (row.status !== "executed" || !row.undo) return REFUSE(row.status === "undone" ? "That was already undone." : "That change can't be undone from here.");
  if (!row.executed_at || Date.now() - new Date(row.executed_at).getTime() > UNDO_WINDOW_MS) return REFUSE("The undo window has passed (24 hours). Fix it in the admin.");
  const spec = row.undo;
  const g = gate(scope, { ...row, target: spec.target }, spec.kind);
  if (g) return g;

  const defU = WEB_DEFS[spec.kind];
  if (row.after_hash) {
    let now: string | null = null;
    try {
      now = hashValue(await defU.readCurrent(scope.actor, spec.target, spec.proposed));
    } catch {
      return REFUSE("Something went wrong checking the current state. Nothing was changed.");
    }
    if (now !== row.after_hash) return REFUSE("This changed after I made the change, so undoing it could overwrite newer work. Check it in the admin. Nothing was changed.");
  }

  const { data: claimed } = await scope.svc
    .from("admin_assistant_actions")
    .update({ status: "undone", undone_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "executed")
    .select("id");
  if (!claimed || claimed.length === 0) return REFUSE("That was already undone.");

  const def = WEB_DEFS[spec.kind];
  // The undo is itself a recorded change: who, when, what, so the trail is complete.
  const { data: audit } = await scope.svc
    .from("admin_assistant_actions")
    .insert({
      actor_id: scope.actor.userId,
      program_id: row.program_id,
      kind: spec.kind,
      status: "running",
      title: `Undo: ${row.title}`,
      target: spec.target,
      payload: spec.proposed,
      row_count: row.row_count,
      undo_of: id,
      confirmed_at: new Date().toISOString(),
      expires_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  const auditId = (audit as { id: string } | null)?.id;
  const finish = (patch: Record<string, unknown>) => (auditId ? scope.svc.from("admin_assistant_actions").update(patch).eq("id", auditId) : Promise.resolve());
  const revert = () => scope.svc.from("admin_assistant_actions").update({ status: "executed", undone_at: null }).eq("id", id);

  try {
    const res = await def.execute(scope.actor, spec.target, spec.proposed);
    if (!res.ok) {
      await revert();
      await finish({ status: "failed", error: res.error });
      return { ok: false, status: "failed", message: `Couldn't undo that: ${res.error}${res.notWritten ? " Nothing was changed." : ""}` };
    }
    const failed = failuresOf(res.after);
    await finish({ status: "executed", executed_at: new Date().toISOString(), after: res.after ?? null, summary: res.summary, row_count: res.rowCount, partial_failures: failed.length ? failed : null });
    if (failed.length > 0) {
      // Some people could not be put back. Keep the change open for undo, narrowed to
      // just those people, so a retry picks up where this stopped.
      const left = failed.map((f) => f.id);
      const ids = Array.isArray(spec.proposed.ids) ? (spec.proposed.ids as string[]).filter((x) => left.includes(x)) : null;
      const narrowed: UndoSpec = ids ? { ...spec, proposed: { ...spec.proposed, ids } } : spec;
      await scope.svc.from("admin_assistant_actions").update({ status: "executed", undone_at: null, undo: narrowed, after_hash: await snapshotAfter(scope, narrowed), partial_failures: failed }).eq("id", id);
      return { ok: false, status: "failed", message: `Undid part of it. ${res.summary} ${failureText(failed)} Press Undo again to retry those.` };
    }
    return { ok: true, status: "undone", message: `Undone. ${res.summary}`, canUndo: false };
  } catch (e) {
    console.error("[ask-lxp] undo threw", e);
    await finish({ status: "failed", error: e instanceof Error ? e.message : String(e) });
    return { ok: false, status: "failed", message: `Something went wrong while undoing this, and it may have gone through in part. Check ${def.resourceFor(spec.target)} in the admin.` };
  }
}
