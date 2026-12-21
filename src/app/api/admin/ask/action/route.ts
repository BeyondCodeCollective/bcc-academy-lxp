import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { createServiceClient } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/auth/session";
import { isPreviewingAsStudent } from "@/lib/auth/preview-mode";
import { canViewInsights, canSwitchPrograms } from "@/lib/roles";
import { brandForHeaders } from "@/lib/programs/brand";
import { resolveBaseProgram } from "@/lib/programs/server";
import { resolveAssistantPrograms, narrowToGrantedAdminPrograms } from "@/lib/admin-assistant/scope";
import { resolveWebActor } from "@/lib/admin-assistant/actions/actor";
import { cancelProposal, confirmProposal, undoProposal, type RunResult } from "@/lib/admin-assistant/actions/run";

// Confirm, cancel or undo a card from Ask LXP. The body carries a proposal id and
// an operation, nothing else: what changes was stored when the card was made.
// Everything is re-checked here: the session, the admin role, preview mode, the
// brand and programs this host resolves to, and the capability for the action.

export const maxDuration = 60;

const OPS = ["confirm", "cancel", "undo"] as const;
type Op = (typeof OPS)[number];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const role = ctx.student?.role ?? "";
  if (!canViewInsights(role) || (await isPreviewingAsStudent(role))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let id = "";
  let op: Op | "" = "";
  try {
    const body = (await request.json()) as { id?: unknown; op?: unknown };
    id = typeof body.id === "string" ? body.id : "";
    op = OPS.find((o) => o === body.op) ?? "";
  } catch {
    /* fallthrough */
  }
  if (!UUID.test(id) || !op) return NextResponse.json({ error: "Bad request." }, { status: 400 });

  const svc = createServiceClient();
  const h = await headers();
  // Same resolution as the admin panel: an entitled program-override cookie
  // (set at sign-in and by the switcher) beats the host, so a Forte admin on
  // the BCC learn host asks about Forte, not the Catalyst hub.
  const rawSlug = (await resolveBaseProgram()).slug;
  const slug = rawSlug === "marketing" ? "catalyst" : rawSlug;
  const hostPrograms = await resolveAssistantPrograms(svc, { brand: brandForHeaders(h), programSlug: slug, canSwitchPrograms: canSwitchPrograms(role) });
  if (hostPrograms.length === 0) return NextResponse.json({ error: "Unknown program." }, { status: 404 });
  const actor = await resolveWebActor(svc, ctx.userId);
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const programs = narrowToGrantedAdminPrograms(
    hostPrograms,
    { role: actor.role, isMaster: actor.isMaster === true, homeProgramId: actor.programId, grants: actor.grants ?? [] },
    canSwitchPrograms(role),
  );
  if (programs.length === 0) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const scope = { svc, actor, scopeProgramIds: programs.map((p) => p.id) };
  let res: RunResult;
  try {
    res = op === "confirm" ? await confirmProposal(scope, id) : op === "cancel" ? await cancelProposal(scope, id) : await undoProposal(scope, id);
  } catch (e) {
    console.error("[ask-lxp] action route failed", e);
    return NextResponse.json({ ok: false, status: "failed", message: "Something went wrong. Check the admin before trying again." }, { status: 500 });
  }
  return NextResponse.json(res, { status: res.ok || res.status === "needs_second_confirm" ? 200 : 409 });
}
