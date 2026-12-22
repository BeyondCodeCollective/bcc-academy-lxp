import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { generateText, stepCountIs } from "ai";
import { createServiceClient } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/auth/session";
import { isPreviewingAsStudent } from "@/lib/auth/preview-mode";
import { canViewInsights, canSwitchPrograms } from "@/lib/roles";
import { brandForHeaders } from "@/lib/programs/brand";
import { logAdminAccess } from "@/app/dashboard/admin/actions-shared";
import { resolveBaseProgram } from "@/lib/programs/server";
import { resolveAssistantPrograms, narrowToGrantedAdminPrograms } from "@/lib/admin-assistant/scope";
import { resolveScopeTrackSlugs } from "@/lib/programs/scope";
import { aiModel, aiModelName, aiProviderOptions } from "@/lib/ai/model";
import { buildAssistantTools, type AssistantContext } from "@/lib/admin-assistant/tools";
import { resolveWebActor } from "@/lib/admin-assistant/actions/actor";
import type { ActionCard } from "@/lib/admin-assistant/actions/run";

// Ask LXP: answers for admins. The tools are fixed, scoped queries, a how-to
// lookup and propose_* tools. A propose tool only stores a card; nothing
// changes until a person confirms it (api/admin/ask/action). Never takes a
// program from the request body. Every question is logged to admin_assistant_log.

const MAX_QUESTION = 400;
const DAILY_LIMIT = 100;
const MAX_STEPS = 5;
// Bulk proposals read a roster; give the model call room to finish.
export const maxDuration = 60;

const FALLBACK = "I can't reach my brain right now. Try again in a minute.";

function systemPrompt(scopeName: string, today: string, courseNames: string[]) {
  return `You are Ask LXP, the assistant for staff who run ${scopeName} on the learning platform. Today is ${today}.
You answer two kinds of questions: numbers and lists about learners, and how to do something in the admin.
Rules:
- Use a tool for every number and every how-to. Never guess a number, a step or a link.
- Tools cover: sign-ups and headcounts, enrollment, progress, attendance, certificates, survey results and exports, session pulse, learner location and demographics, event headcounts, the monthly user export (a program CSV, one row per learner per course), and looking up one learner (login and confirmation status).
- Tables, notes and links come from the tools and are shown to the person automatically, so do not repeat the table. Write one or two plain sentences that say what the result means and name ${scopeName} as the scope.
- Every table already states what was counted, the filters and the date window. If the person asked for a different window or filter, call the tool again with it.
- Changes: you never change anything yourself. For enroll or remove people, certificates, names, sign-up list, invite emails, course visibility or text, session dates and event status, call the matching propose_ tool. It shows a confirm card with exactly what will change. After a propose tool, say in one sentence to check the card and press Confirm, and that nothing has changed yet. Never say it is done.
- If a propose tool refuses, tell the person why in plain words and offer the admin how-to. For anything without a propose tool (role changes, deleting, announcements, new courses or events, surveys, staff access, landing pages), say there is no quick action for it and give the how-to link.
- For "remove everyone except these", pass the people to keep as exceptEmails. Never guess emails.
- If a how-to has no admin screen, say so plainly. Never invent steps.
- If a question is outside learner numbers and admin how-tos, say so in one sentence.
- "This month" means the current calendar month. Convert dates to YYYY-MM-DD for the tools.
- Plain language. No em dashes. No filler.
Courses in scope: ${courseNames.join(", ") || "none"}.`;
}

export async function POST(request: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const role = ctx.student?.role ?? "";
  // Admins only for now (same group that sees Analytics). Instructors are
  // scoped to their own tracks elsewhere, and v1 does not model that.
  if (!canViewInsights(role) || (await isPreviewingAsStudent(role))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let question = "";
  try {
    const body = (await request.json()) as { question?: unknown };
    question = typeof body.question === "string" ? body.question.trim() : "";
  } catch {
    /* fallthrough */
  }
  if (!question) return NextResponse.json({ error: "Ask a question first." }, { status: 400 });
  if (question.length > MAX_QUESTION) {
    return NextResponse.json({ error: `Keep it under ${MAX_QUESTION} characters.` }, { status: 400 });
  }

  const svc = createServiceClient();

  // Scope comes from the host (brand first, then program), resolved server-side.
  const h = await headers();
  // Same resolution as the admin panel: an entitled program-override cookie
  // (set at sign-in and by the switcher) beats the host, so a Forte admin on
  // the BCC learn host asks about Forte, not the Catalyst hub.
  const rawSlug = (await resolveBaseProgram()).slug;
  const slug = rawSlug === "marketing" ? "catalyst" : rawSlug;
  const brand = brandForHeaders(h);
  const hostPrograms = await resolveAssistantPrograms(svc, { brand, programSlug: slug, canSwitchPrograms: canSwitchPrograms(role) });
  if (hostPrograms.length === 0) return NextResponse.json({ error: "Unknown program." }, { status: 404 });
  const actor = await resolveWebActor(svc, ctx.userId);
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const programs = narrowToGrantedAdminPrograms(
    hostPrograms,
    { role: actor.role, isMaster: actor.isMaster === true, homeProgramId: actor.programId, grants: actor.grants ?? [] },
    canSwitchPrograms(role),
  );
  if (programs.length === 0) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const programIds = programs.map((p) => p.id);
  const slugs = programs.map((p) => p.slug);
  const primary = programs.find((p) => p.slug === slug) ?? programs[0];
  const scopeName = brand && programs.length > 1 ? (brand === "bgc" ? "BGC" : "BCC") : primary.name;

  // Daily cap. A missing log table must never block answers.
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const { count } = await svc
    .from("admin_assistant_log")
    .select("*", { count: "exact", head: true })
    .eq("student_id", ctx.userId)
    .gte("created_at", dayStart.toISOString());
  if ((count ?? 0) >= DAILY_LIMIT) {
    return NextResponse.json({ reply: "That is a full day of questions. Try again tomorrow." }, { status: 429 });
  }

  const trackSlugs = await resolveScopeTrackSlugs({ slugs, ids: programIds });
  const { data: names } = await svc.from("track_overrides").select("track_slug, name").in("program_id", programIds);
  const nameBySlug = new Map(((names ?? []) as { track_slug: string; name: string | null }[]).map((r) => [r.track_slug, r.name ?? r.track_slug]));
  const courses = trackSlugs.map((s) => ({ slug: s, name: nameBySlug.get(s) ?? s }));

  const ac: AssistantContext = {
    svc,
    programs,
    programIds,
    courses,
    table: null,
    link: null,
    toolsUsed: [],
    logAccess: (resource, rowCount) =>
      logAdminAccess(svc, { actorUserId: ctx.userId, programId: primary.id, action: "view", resource: `ask-lxp:${resource}`, rowCount }),
  };
  ac.actor = actor;
  ac.cards = [];
  let reply = "";
  let answered = true;
  let usage: { inputTokens?: number; outputTokens?: number } | undefined;
  try {
    const result = await generateText({
      model: aiModel(),
      system: systemPrompt(scopeName, new Date().toISOString().slice(0, 10), courses.map((c) => c.name)),
      messages: [{ role: "user", content: question }],
      tools: buildAssistantTools(ac),
      stopWhen: stepCountIs(MAX_STEPS),
      maxOutputTokens: 800,
      providerOptions: aiProviderOptions(),
    });
    reply = result.text.trim() || (ac.cards?.length ? "Check the card below. Nothing has changed yet." : ac.table || ac.link ? "Here you go." : "I could not find an answer to that.");
    usage = result.usage;
    answered = !!(ac.table || ac.link || ac.cards?.length || result.text.trim());
  } catch (err) {
    console.error("[ask-lxp] model call failed", err);
    reply = FALLBACK;
    answered = false;
  }

  // Log after answering; a failed insert (e.g. migration not applied yet) is not the user's problem.
  const { error: logErr } = await svc.from("admin_assistant_log").insert({
    student_id: ctx.userId,
    program_id: primary.id,
    question,
    tools_used: ac.toolsUsed,
    answered,
    model: aiModelName(),
    input_tokens: usage?.inputTokens ?? null,
    output_tokens: usage?.outputTokens ?? null,
  });
  if (logErr) console.error("[ask-lxp] log insert failed", logErr.message);

  const cards: ActionCard[] = ac.cards ?? [];
  return NextResponse.json({ reply, table: ac.table, link: ac.link, cards }, { status: answered ? 200 : 503 });
}
