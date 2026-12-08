// POST /api/admin/edit-chat: the endpoint behind the admin "Ask Claude" panel.
// Server-side gate and scope on every call; see src/lib/admin-edit-chat.

import { NextResponse } from "next/server";
import { confirm, gate, propose, resolveScope } from "@/lib/admin-edit-chat";
import { liveSources } from "@/lib/slack-agent/sources";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const who = await gate();
  if (!who.ok) return NextResponse.json({ error: who.status === 401 ? "Unauthorized" : "Forbidden" }, { status: who.status });

  let body: { action?: unknown; message?: unknown; token?: unknown; courseSlug?: unknown; title?: unknown } | null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Bad request" }, { status: 400 });

  // Adding a draft card to the board Inbox is the only thing that needs no course.
  if (body.action === "board") {
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
    if (!title) return NextResponse.json({ error: "Bad request" }, { status: 400 });
    return NextResponse.json({ reply: await liveSources.capture(title, `Queued from the admin edit chat by ${who.actor.email}.`) });
  }

  const scope = await resolveScope(who.actor, body.courseSlug);
  if (!scope) return NextResponse.json({ reply: "Open a course's admin page first. I edit the course you are on." });

  if (body.action === "propose") {
    return NextResponse.json(await propose(who.actor, scope, typeof body.message === "string" ? body.message : ""));
  }
  if (body.action === "confirm") return NextResponse.json(await confirm(who.actor, scope, body.token));
  return NextResponse.json({ error: "Bad request" }, { status: 400 });
}
