import { jsonSchema, tool } from "ai";
import { ACTIONS } from "@/lib/slack-agent/actions";
import { findEvent } from "@/lib/slack-agent/resolve";
import { readAllowlistMatches } from "@/lib/admin-core/allowlist";
import { assertTrackInActorProgram } from "@/app/dashboard/admin/actions-shared";
import { chunk, pageAll, pickCourses, type AssistantContext } from "./shared";
import { mayRunKind, storeProposal } from "./actions/run";
import { cleanEmails, emailKnownInScope, peopleByEmails, peopleByIds, sortPeople, skippedText, inScope, isRealLearner, type Person } from "./actions/scope-guard";
import { MAX_BULK_ROWS, type Intent, type Prepared, type Proposal, type WebKind } from "./actions/types";
import { emailPattern, sameEmail } from "@/lib/email-match";

// The propose tools. Each one checks the request and stores a proposal row,
// then returns. None of them writes anything else: a change only runs when the
// person clicks Confirm on the card (see actions/run.ts).

type Obj = Record<string, unknown>;
const NO_ACTOR = "Changes aren't available in this view. Offer the admin screen instead.";
type Course = { trackSlug: string; programSlug: string; programId: string; name: string };

const intent = (o: Partial<Intent>): Intent => ({
  action: "unsupported", course: null, week: null, date: null, time: null, message: null,
  emails: null, landingPage: null, field: null, value: null, clarification: null, ...o,
});

const obj = (properties: Obj, required: string[] = []) => ({ type: "object", additionalProperties: false, required, properties }) as never;
const COURSE_PROP = { type: "string", description: "The course, by name or slug, as listed in scope." };
const EMAILS_PROP = { type: "array", items: { type: "string" }, description: "Email addresses, exactly as the person gave them." };

const names = (ps: Person[]) => ps.slice(0, MAX_BULK_ROWS).map((p) => `${p.name} (${p.email})`);

async function courseRef(ctx: AssistantContext, query: string | undefined): Promise<{ ok: true; course: Course } | { ok: false; ask: string }> {
  const hits = pickCourses(ctx.courses, query);
  if (!query) return { ok: false, ask: "Which course?" };
  if (!ctx.actor) return { ok: false, ask: NO_ACTOR };
  if (hits.length === 0) return { ok: false, ask: `I couldn't find a course matching "${query}" in ${ctx.programs.map((p) => p.name).join(", ")}.` };
  if (hits.length > 1) return { ok: false, ask: `More than one course matches "${query}": ${hits.slice(0, 6).map((c) => c.name).join(", ")}. Which one?` };
  const { data } = await ctx.svc.from("track_overrides").select("program_id, name").eq("track_slug", hits[0].slug).in("program_id", ctx.programIds).limit(1);
  const row = (data as { program_id: string; name: string | null }[] | null)?.[0];
  const program = ctx.programs.find((p) => p.id === row?.program_id);
  if (!row || !program) return { ok: false, ask: `I can't tell which program ${hits[0].name} belongs to, so I won't change it. Use the admin.` };
  try {
    await assertTrackInActorProgram(ctx.actor!, ctx.svc, hits[0].slug);
  } catch {
    return { ok: false, ask: "You don't have access to that course." };
  }
  return { ok: true, course: { trackSlug: hits[0].slug, programSlug: program.slug, programId: program.id, name: hits[0].name } };
}

/** Store the proposal and remember the card so the route can show it. */
async function offer(ctx: AssistantContext, toolName: string, p: Proposal) {
  ctx.toolsUsed.push(toolName);
  if (!ctx.actor) return { refused: NO_ACTOR };
  if (!mayRunKind(ctx.actor!, p.kind)) return { refused: "This account can't make that change. Offer the admin screen instead." };
  const card = await storeProposal(ctx.svc, ctx.actor!.userId, p);
  if (!card) return { refused: "I couldn't save that proposal, so nothing is waiting. Try again in a minute." };
  (ctx.cards ??= []).push(card);
  return {
    proposed: true,
    cardShown: true,
    title: p.title,
    rows: p.rowCount,
    needsSecondConfirm: card.needsSecondConfirm,
    note: "A confirm card is on screen. Nothing has changed yet. Tell the person to check the card and press Confirm.",
  };
}

/** Run a Slack-agent prepare(), then pin the result to this request's scope. */
async function viaPrepare(ctx: AssistantContext, toolName: string, kind: WebKind, i: Intent, programIdOf: (t: Obj) => string[]) {
  ctx.toolsUsed.push(toolName);
  if (!ctx.actor) return { refused: NO_ACTOR };
  const prep = (await ACTIONS[kind as keyof typeof ACTIONS].prepare(ctx.actor!, i, new Date().toISOString().slice(0, 10))) as Prepared | { ok: true; proposal: Obj } | { ok: false; ask: string };
  if (!prep.ok) return { refused: prep.ask };
  const sp = (prep as { proposal: { kind: string; title: string; target: Obj; proposed: Obj; before: unknown; rows: Proposal["rows"]; note?: string } }).proposal;
  const ids = programIdOf(sp.target);
  if (ids.length === 0 || ids.some((id) => !ctx.programIds.includes(id))) {
    return { refused: "That is outside the programs you can manage from this site, so I can't change it from here." };
  }
  return offer(ctx, toolName, {
    kind, title: sp.title, target: sp.target, proposed: sp.proposed, before: sp.before, rows: sp.rows, note: sp.note,
    rowCount: 1, programId: ids[0],
  });
}

type Pick = { ok: true; people: Person[]; skipped: string; alreadyInCount: number } | { ok: false; ask: string };

/** Who a bulk action covers: named emails, or everyone enrolled (optionally except some). */
async function pickPeople(
  ctx: AssistantContext, course: Course,
  o: { emails?: string[]; exceptEmails?: string[]; everyone?: boolean },
): Promise<Pick> {
  const scope = ctx.programIds;
  const emails = cleanEmails(o.emails);
  const except = cleanEmails(o.exceptEmails);
  if (emails.length === 0 && !o.everyone && except.length === 0) return { ok: false, ask: "Which people? Give their emails, or say everyone in the course." };
  if (emails.length > 0) {
    const found = await peopleByEmails(ctx.svc, emails);
    const sorted = sortPeople(emails, found, scope);
    if (sorted.ok.length === 0) return { ok: false, ask: `I can't act on any of those. ${skippedText(sorted)}`.trim() };
    return { ok: true, people: sorted.ok, skipped: skippedText(sorted), alreadyInCount: 0 };
  }
  const rows = await pageAll<{ student_id: string }>((f, t) => ctx.svc.from("student_tracks").select("student_id").eq("track_slug", course.trackSlug).eq("program_id", course.programId).range(f, t), MAX_BULK_ROWS + 1);
  if (rows.error) return { ok: false, ask: "I couldn't read the roster just now." };
  if (rows.rows.length > MAX_BULK_ROWS) return { ok: false, ask: `That is more than ${MAX_BULK_ROWS} people. I do at most ${MAX_BULK_ROWS} at a time. Name them, or use the admin.` };
  const everyone = (await peopleByIds(ctx.svc, rows.rows.map((r) => r.student_id))).filter((p) => inScope(p, scope) && isRealLearner(p));
  if (except.length === 0) return { ok: true, people: everyone, skipped: "Staff and test accounts are left out.", alreadyInCount: 0 };
  const keep = new Set(except);
  const matched = everyone.filter((p) => keep.has(p.email));
  if (matched.length === 0) {
    return { ok: false, ask: `None of the emails you want to keep are enrolled in ${course.name}, so this would remove everyone. I won't do that. Check the emails.` };
  }
  const missing = except.filter((e) => !everyone.some((p) => p.email === e));
  return {
    ok: true,
    people: everyone.filter((p) => !keep.has(p.email)),
    skipped: `Keeping ${matched.length}.${missing.length ? ` Not enrolled, so nothing to keep: ${missing.join(", ")}.` : ""}`,
    alreadyInCount: matched.length,
  };
}

const enrolledIds = async (ctx: AssistantContext, course: Course, ids: string[]) => {
  const out = new Set<string>();
  for (const part of chunk(ids)) {
    const { data } = await ctx.svc.from("student_tracks").select("student_id").eq("track_slug", course.trackSlug).in("student_id", part);
    for (const r of (data ?? []) as { student_id: string }[]) out.add(r.student_id);
  }
  return out;
};
const withCert = async (ctx: AssistantContext, course: Course, ids: string[]) => {
  const out = new Set<string>();
  for (const part of chunk(ids)) {
    const { data } = await ctx.svc.from("track_completions").select("student_id").eq("track_slug", course.trackSlug).eq("program_id", course.programId).in("student_id", part);
    for (const r of (data ?? []) as { student_id: string }[]) out.add(r.student_id);
  }
  return out;
};

const target = (c: Course, ctx: AssistantContext): Obj => ({
  programId: c.programId, programSlug: c.programSlug, trackSlug: c.trackSlug, courseName: c.name, scopeProgramIds: ctx.programIds,
});

export function actionTools(ctx: AssistantContext) {
  return {
    propose_enrollment: tool({
      description:
        "Propose enrolling people in a course, or removing them (bulk is fine). For 'remove everyone except these four', set op to unenroll and put those four in exceptEmails. Shows a confirm card; nothing changes until the person presses Confirm. Removing keeps their progress, attendance and certificates, and takes them off the course's sign-up list so signing in does not re-add them.",
      inputSchema: jsonSchema<{ course: string; op: "enroll" | "unenroll"; emails?: string[]; exceptEmails?: string[] }>(
        obj({ course: COURSE_PROP, op: { type: "string", enum: ["enroll", "unenroll"] }, emails: EMAILS_PROP, exceptEmails: { ...EMAILS_PROP, description: "People to keep. With unenroll, everyone else enrolled is removed." } }, ["course", "op"]),
      ),
      execute: async (a) => {
        const c = await courseRef(ctx, a.course);
        if (!c.ok) return { refused: c.ask };
        if (a.op === "enroll" && a.exceptEmails?.length) return { refused: "'Except' only works when removing people. Give the emails to enroll." };
        const pick = await pickPeople(ctx, c.course, { emails: a.emails, exceptEmails: a.exceptEmails, everyone: false });
        if (!pick.ok) return { refused: pick.ask };
        const have = await enrolledIds(ctx, c.course, pick.people.map((p) => p.id));
        const todo = pick.people.filter((p) => (a.op === "enroll" ? !have.has(p.id) : have.has(p.id)));
        if (todo.length === 0) return { refused: `Nothing to change: everyone listed is already ${a.op === "enroll" ? "enrolled in" : "out of"} ${c.course.name}.` };
        if (todo.length > MAX_BULK_ROWS) return { refused: `That is ${todo.length} people. I do at most ${MAX_BULK_ROWS} at a time.` };
        const same = pick.people.length - todo.length;
        const enroll = a.op === "enroll";
        return offer(ctx, "propose_enrollment", {
          kind: "bulk_enrollment",
          title: `${enroll ? "Enroll" : "Remove"} ${todo.length} ${todo.length === 1 ? "person" : "people"} ${enroll ? "in" : "from"} ${c.course.name}`,
          target: target(c.course, ctx),
          proposed: { op: a.op, ids: todo.map((p) => p.id) },
          before: [...have].filter((id) => todo.some((p) => p.id === id)).sort(),
          rows: [{ label: c.course.name, current: enroll ? "Not enrolled" : "Enrolled", next: enroll ? "Enrolled" : "Removed" }],
          note: [
            enroll ? "No email is sent. They see the course next time they open their dashboard." : "Their progress, attendance and certificates stay. Their sign-up list entry for this course is removed so signing in doesn't re-add them. No email is sent.",
            same ? `${same} already ${enroll ? "enrolled" : "out"}, left alone.` : "",
            pick.skipped,
            "Undo puts everything back.",
          ].filter(Boolean).join(" "),
          people: names(todo),
          rowCount: todo.length,
          programId: c.course.programId,
        });
      },
    }),

    propose_move_learner: tool({
      description: "Propose moving ONE learner to another course (they leave the old one) or to another cohort of the same course. Shows a confirm card. For adding or removing people use propose_enrollment.",
      inputSchema: jsonSchema<{ email: string; course: string; toCourse?: string; cohort?: string }>(
        obj({ email: { type: "string" }, course: { ...COURSE_PROP, description: "The course they are in now." }, toCourse: { type: "string", description: "Move to this course." }, cohort: { type: "string", description: "Move to this cohort of the course." } }, ["email", "course"]),
      ),
      execute: async (a) => {
        if (!a.toCourse === !a.cohort) return { refused: "Say either the new course or the new cohort, not both and not neither." };
        const from = await courseRef(ctx, a.course);
        if (!from.ok) return { refused: from.ask };
        const to = a.toCourse ? await courseRef(ctx, a.toCourse) : null;
        if (to && !to.ok) return { refused: to.ask };
        return viaPrepare(ctx, "propose_move_learner", "enrollment", intent({
          action: "enrollment", op: to ? "move" : "cohort", person: a.email, course: from.course.name, toCourse: to?.ok ? to.course.name : null, cohort: a.cohort ?? null,
        }), (t) => [(t.from as Obj | undefined)?.programId, (t.to as Obj | null | undefined)?.programId].filter((x): x is string => typeof x === "string"));
      },
    }),

    propose_allowlist_add: tool({
      description: "Propose adding emails to a course's sign-up list so those people can create an account and join. Shows a confirm card. No email is sent.",
      inputSchema: jsonSchema<{ course: string; emails: string[] }>(obj({ course: COURSE_PROP, emails: EMAILS_PROP }, ["course", "emails"])),
      execute: async (a) => {
        const c = await courseRef(ctx, a.course);
        if (!c.ok) return { refused: c.ask };
        const emails = cleanEmails(a.emails);
        if (emails.length === 0) return { refused: "I didn't find any valid email addresses." };
        if (emails.length > MAX_BULK_ROWS) return { refused: `That is ${emails.length} emails. I add at most ${MAX_BULK_ROWS} at a time.` };
        const already = await readAllowlistMatches(ctx.svc, c.course.trackSlug, emails);
        const toAdd = emails.filter((e) => !already.includes(e));
        if (toAdd.length === 0) return { refused: `Everyone listed is already on the ${c.course.name} sign-up list.` };
        return offer(ctx, "propose_allowlist_add", {
          kind: "allowlist_add",
          title: `Add ${toAdd.length} ${toAdd.length === 1 ? "email" : "emails"} to ${c.course.name}`,
          target: { ...target(c.course, ctx), courseName: c.course.name },
          proposed: { emails: toAdd, watched: emails },
          before: already,
          rows: [{ label: "Sign-up list", current: already.length ? `Already on it: ${already.length}` : "None of these are on it", next: `Add ${toAdd.length}` }],
          note: "They can sign up and join this course. No invitation email is sent. Undo takes them back off.",
          people: toAdd.slice(0, MAX_BULK_ROWS),
          rowCount: toAdd.length,
          programId: c.course.programId,
        });
      },
    }),

    propose_certificates: tool({
      description:
        "Propose issuing certificates for a course: named people, or everyone enrolled. By default NO email goes out (set sendEmail only when the person asks to email it). People who already have one are skipped. Shows a confirm card.",
      inputSchema: jsonSchema<{ course: string; emails?: string[]; everyone?: boolean; sendEmail?: boolean }>(
        obj({ course: COURSE_PROP, emails: EMAILS_PROP, everyone: { type: "boolean", description: "Every enrolled learner in the course." }, sendEmail: { type: "boolean", description: "Also email the certificate link. Default false." } }, ["course"]),
      ),
      execute: async (a) => {
        const c = await courseRef(ctx, a.course);
        if (!c.ok) return { refused: c.ask };
        const pick = await pickPeople(ctx, c.course, { emails: a.emails, everyone: a.everyone });
        if (!pick.ok) return { refused: pick.ask };
        const has = await withCert(ctx, c.course, pick.people.map((p) => p.id));
        const todo = pick.people.filter((p) => !has.has(p.id));
        if (todo.length === 0) return { refused: `Everyone listed already has a ${c.course.name} certificate.` };
        if (todo.length > MAX_BULK_ROWS) return { refused: `That is ${todo.length} people. I do at most ${MAX_BULK_ROWS} at a time.` };
        const send = a.sendEmail === true;
        return offer(ctx, "propose_certificates", {
          kind: "certificate_issue",
          title: `Issue ${todo.length} ${c.course.name} ${todo.length === 1 ? "certificate" : "certificates"}`,
          target: target(c.course, ctx),
          proposed: { ids: todo.map((p) => p.id), sendEmail: send },
          before: [...has].filter((id) => todo.some((p) => p.id === id)).sort(),
          rows: [{ label: "Certificate", current: "None", next: "Issued" }, { label: "Email", current: "", next: send ? "Sent to each person" : "Not sent" }],
          note: [send ? "Each person gets the existing certificate email. Undo removes the certificate but cannot unsend an email." : "No email goes out. You can send it later.", has.size ? `${has.size} already have one, skipped.` : "", pick.skipped].filter(Boolean).join(" "),
          people: names(todo),
          rowCount: todo.length,
          irreversible: send,
          programId: c.course.programId,
        });
      },
    }),

    propose_certificate_email: tool({
      description: "Propose re-sending the existing certificate email to people who already hold a certificate (lost it, bounced, or issued without email). Shows a confirm card. Cannot be undone.",
      inputSchema: jsonSchema<{ course: string; emails?: string[]; everyone?: boolean }>(obj({ course: COURSE_PROP, emails: EMAILS_PROP, everyone: { type: "boolean" } }, ["course"])),
      execute: async (a) => {
        const c = await courseRef(ctx, a.course);
        if (!c.ok) return { refused: c.ask };
        const pick = await pickPeople(ctx, c.course, { emails: a.emails, everyone: a.everyone });
        if (!pick.ok) return { refused: pick.ask };
        const has = await withCert(ctx, c.course, pick.people.map((p) => p.id));
        const todo = pick.people.filter((p) => has.has(p.id));
        if (todo.length === 0) return { refused: "None of those people hold a certificate yet. Issue it first." };
        if (todo.length > MAX_BULK_ROWS) return { refused: `That is ${todo.length} people. I do at most ${MAX_BULK_ROWS} at a time.` };
        return offer(ctx, "propose_certificate_email", {
          kind: "certificate_email",
          title: `Email ${todo.length} ${c.course.name} ${todo.length === 1 ? "certificate" : "certificates"}`,
          target: target(c.course, ctx),
          proposed: { ids: todo.map((p) => p.id) },
          before: todo.map((p) => p.id).sort(),
          rows: [{ label: "Email", current: "", next: "Certificate link sent to each person" }],
          note: `Uses the same certificate email as the admin. An email cannot be unsent, so this has no Undo.${todo.length < pick.people.length ? ` ${pick.people.length - todo.length} have no certificate and are skipped.` : ""}`,
          people: names(todo),
          rowCount: todo.length,
          irreversible: true,
          programId: c.course.programId,
        });
      },
    }),

    propose_name_fix: tool({
      description: "Propose correcting a learner's first and/or last name (it prints on certificates). Find them by email. Shows a confirm card.",
      inputSchema: jsonSchema<{ email: string; firstName?: string; lastName?: string }>(obj({ email: { type: "string" }, firstName: { type: "string" }, lastName: { type: "string" } }, ["email"])),
      execute: async (a) => {
        if (!a.firstName?.trim() && !a.lastName?.trim()) return { refused: "What should the name be?" };
        const [email] = cleanEmails([a.email]);
        if (!email) return { refused: "That doesn't look like an email address." };
        const found = await peopleByEmails(ctx.svc, [email]);
        const sorted = sortPeople([email], found, ctx.programIds);
        if (sorted.ok.length === 0) return { refused: `I can't change that person. ${skippedText(sorted)}`.trim() };
        const p = sorted.ok[0];
        const first = a.firstName?.trim().slice(0, 80);
        const last = a.lastName?.trim().slice(0, 80);
        const rows = [
          ...(first && first !== p.firstName ? [{ label: "First name", current: p.firstName || "(none)", next: first }] : []),
          ...(last && last !== p.lastName ? [{ label: "Last name", current: p.lastName || "(none)", next: last }] : []),
        ];
        if (rows.length === 0) return { refused: "That is already how the name reads. Nothing to change." };
        return offer(ctx, "propose_name_fix", {
          kind: "name_fix",
          title: `Fix the name for ${p.email}`,
          target: { studentId: p.id, email: p.email, programId: p.programId, scopeProgramIds: ctx.programIds },
          proposed: { ...(first && first !== p.firstName ? { first } : {}), ...(last && last !== p.lastName ? { last } : {}) },
          before: { first: p.firstName, last: p.lastName },
          rows,
          note: "Certificates and Zoom use the new name from now on. Certificates already issued are not reprinted. Undo puts the old name back.",
          rowCount: 1,
          programId: p.programId,
        });
      },
    }),

    propose_login_invite: tool({
      description: "Propose re-sending a course invite email to one person who can't log in or never got their email. Use after the learner lookup shows why. Shows a confirm card. An email cannot be unsent.",
      inputSchema: jsonSchema<{ course: string; email: string }>(obj({ course: COURSE_PROP, email: { type: "string" } }, ["course", "email"])),
      execute: async (a) => {
        const c = await courseRef(ctx, a.course);
        if (!c.ok) return { refused: c.ask };
        const [email] = cleanEmails([a.email]);
        if (!email) return { refused: "That doesn't look like an email address." };
        if (!(await emailKnownInScope(ctx.svc, email, c.course.trackSlug, ctx.programIds))) {
          return { refused: `${email} isn't a learner, invite or sign-up entry in ${c.course.name}'s program, so I won't email it. Add them to the sign-up list first, or use the Invites screen.` };
        }
        const { data } = await ctx.svc.from("invites").select("status, sent_at, email").eq("track_slug", c.course.trackSlug).ilike("email", emailPattern(email));
        const [inv] = sameEmail(data as { status: string | null; sent_at: string | null; email: string }[] | null, email);
        return offer(ctx, "propose_login_invite", {
          kind: "login_invite",
          title: `Send the ${c.course.name} invite to ${email}`,
          target: { ...target(c.course, ctx), email },
          proposed: {},
          before: inv ? { status: inv.status, sentAt: inv.sent_at } : null,
          rows: [{ label: email, current: inv ? `Invite ${inv.status ?? "on record"}${inv.sent_at ? `, sent ${inv.sent_at.slice(0, 10)}` : ""}` : "No invite yet", next: "Invite email sent" }],
          note: "Sends the same invite email as the Invites screen, with their one-click link. An email cannot be unsent, so this has no Undo.",
          rowCount: 1,
          irreversible: true,
          programId: c.course.programId,
        });
      },
    }),

    propose_course_visibility: tool({
      description: "Propose publishing (show) or unpublishing (hide) a course. Reversible. Shows a confirm card.",
      inputSchema: jsonSchema<{ course: string; value: "show" | "hide" }>(obj({ course: COURSE_PROP, value: { type: "string", enum: ["show", "hide"] } }, ["course", "value"])),
      execute: async (a) => {
        const c = await courseRef(ctx, a.course);
        if (!c.ok) return { refused: c.ask };
        return viaPrepare(ctx, "propose_course_visibility", "course_visibility", intent({ action: "course_visibility", course: c.course.name, value: a.value }), (t) => [t.programId as string]);
      },
    }),

    propose_course_text: tool({
      description: "Propose changing one line on a course page: field is one of the editable course fields (for example the description, join link or a session topic). Shows a confirm card. For anything bigger, give the admin link instead.",
      inputSchema: jsonSchema<{ course: string; field: string; value: string; week?: number }>(
        obj({ course: COURSE_PROP, field: { type: "string", description: "The field name the person used, e.g. description, join link, session topic." }, value: { type: "string" }, week: { type: "number", description: "Session number, only for a session topic." } }, ["course", "field", "value"]),
      ),
      execute: async (a) => {
        const c = await courseRef(ctx, a.course);
        if (!c.ok) return { refused: c.ask };
        return viaPrepare(ctx, "propose_course_text", "course_field", intent({ action: "course_field", course: c.course.name, field: a.field, value: a.value, week: a.week ?? null }), (t) => [t.programId as string]);
      },
    }),

    propose_session_time: tool({
      description: "Propose changing the date and/or time (Eastern, 24-hour HH:MM) of one session of a course. Shows a confirm card. No email is sent.",
      inputSchema: jsonSchema<{ course: string; week: number; date?: string; time?: string }>(
        obj({ course: COURSE_PROP, week: { type: "number" }, date: { type: "string", description: "YYYY-MM-DD" }, time: { type: "string", description: "HH:MM, 24-hour, Eastern" } }, ["course", "week"]),
      ),
      execute: async (a) => {
        const c = await courseRef(ctx, a.course);
        if (!c.ok) return { refused: c.ask };
        return viaPrepare(ctx, "propose_session_time", "session_schedule", intent({ action: "session_schedule", course: c.course.name, week: a.week, date: a.date ?? null, time: a.time ?? null }), (t) => [t.programId as string]);
      },
    }),

    propose_event_status: tool({
      description: "Propose opening an event for registration, closing it, or setting it back to draft. Shows a confirm card. No email is sent.",
      inputSchema: jsonSchema<{ event: string; status: "open" | "close" | "draft" }>(obj({ event: { type: "string", description: "Words from the event title." }, status: { type: "string", enum: ["open", "close", "draft"] } }, ["event", "status"])),
      execute: async (a) => {
        const ev = await findEvent(ctx.svc, a.event);
        if (!ev.ok) return { refused: ev.ask };
        if (!ctx.programIds.includes(ev.value.program_id)) return { refused: "That event belongs to another program, so I can't change it from here." };
        return viaPrepare(ctx, "propose_event_status", "event_status", intent({ action: "event_status", event: ev.value.title, value: a.status }), (t) => [t.programId as string]);
      },
    }),
  };
}
