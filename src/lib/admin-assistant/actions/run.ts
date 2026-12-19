import type { SupabaseClient } from "@supabase/supabase-js";
import { hashValue } from "@/lib/slack-agent/proposal";
import { hasCapability } from "@/lib/roles";
import { WEB_DEFS } from "./registry";
import { BULK_LIMIT, PROPOSAL_TTL_MS, UNDO_WINDOW_MS, type CardRow, type Proposal, type UndoSpec, type WebActor, type WebKind } from "./types";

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
  undo: UndoSpec | null;
  executed_at: string | null;
  expires_at: string;
};

const COLS = "id, actor_id, program_id, kind, status, title, target, payload, card, row_count, needs_second_confirm, before_hash, before, undo, executed_at, expires_at";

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
  return (data as Row | null) ?? null;
}

/** Same gates for confirm and undo: capability, and the request's own scope. */
function gate(scope: RunScope, row: Row, kind: WebKind): RunResult | null {
  if (!WEB_DEFS[kind]) return REFUSE("I don't know that action.");
  if (!mayRunKind(scope.actor, kind)) return REFUSE("You don't have access to do that. Nothing was changed.");
  const programId = (row.target.programId as string | null | undefined) ?? row.program_id;
  if (!programId || !scope.scopeProgramIds.includes(programId)) return REFUSE("That belongs to another program, so I can't run it from here. Nothing was changed.");
  return null;
}

export async function confirmProposal(scope: RunScope, id: string, second: boolean): Promise<RunResult> {
  const row = await load(scope, id);
  if (!row) return REFUSE("I can't find that card. Ask me again.");
  if (row.status !== "proposed") {
    return REFUSE(row.status === "executed" || row.status === "running" ? "This was already confirmed, so I didn't run it a second time." : `This card is ${row.status} and can't be confirmed now.`);
  }
  const g = gate(scope, row, row.kind);
  if (g) return g;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await scope.svc.from("admin_assistant_actions").update({ status: "expired" }).eq("id", id).eq("status", "proposed");
    return REFUSE("This card expired. Ask me again to get a fresh one. Nothing was changed.");
  }
  if (row.needs_second_confirm && !second) {
    return { ok: false, status: "needs_second_confirm", message: `This changes ${row.row_count} rows. Confirm once more to run it.` };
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
  await scope.svc
    .from("admin_assistant_actions")
    .update({ status: "executed", executed_at: new Date().toISOString(), after: res.after ?? null, summary: res.summary, undo, row_count: res.rowCount })
    .eq("id", id);
  return { ok: true, status: "executed", message: res.summary, canUndo: !!undo };
}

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
    await finish({ status: "executed", executed_at: new Date().toISOString(), after: res.after ?? null, summary: res.summary, row_count: res.rowCount });
    return { ok: true, status: "undone", message: `Undone. ${res.summary}`, canUndo: false };
  } catch (e) {
    console.error("[ask-lxp] undo threw", e);
    await finish({ status: "failed", error: e instanceof Error ? e.message : String(e) });
    return { ok: false, status: "failed", message: `Something went wrong while undoing this, and it may have gone through in part. Check ${def.resourceFor(spec.target)} in the admin.` };
  }
}
