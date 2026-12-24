import { assignStudentTrackCore, removeStudentTrackCore } from "@/lib/admin-core/enrollment";
import { addAllowedEmailsCore, readAllowlistMatches, removeAllowedEmailsCore } from "@/lib/admin-core/allowlist";
import { ACTIONS } from "@/lib/slack-agent/actions";
import { issueCertificatesBulk, sendCertificateEmailsBulk, revokeCompletion } from "@/app/dashboard/admin/actions-misc";
import { updateStudentAction } from "@/app/dashboard/admin/actions-students";
import { sendTestInvite } from "@/app/dashboard/admin/invites/actions";
import { chunk } from "../shared";
import { peopleByIds, inScope, isRealLearner, emailKnownInScope } from "./scope-guard";
import type { WebActionDef, WebActor } from "./types";
import { emailPattern, sameEmail } from "@/lib/email-match";

type Obj = Record<string, unknown>;
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const course = (t: Obj) => ({
  trackSlug: t.trackSlug as string,
  programSlug: t.programSlug as string,
  courseName: t.courseName as string,
  programId: t.programId as string,
});
const scopeOf = (t: Obj) => strs(t.scopeProgramIds);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Runs one call per id, ten at a time, so a 200-person change finishes inside the request. */
async function eachId(ids: string[], fn: (id: string) => Promise<void>) {
  const done: string[] = [];
  const failed: { id: string; error: string }[] = [];
  for (const part of chunk(ids, 10)) {
    await Promise.all(
      part.map(async (id) => {
        try {
          await fn(id);
          done.push(id);
        } catch (e) {
          failed.push({ id, error: e instanceof Error ? e.message : String(e) });
        }
      }),
    );
  }
  return { done, failed };
}

/** Everyone in the batch must still be a real learner inside the request's scope. */
async function guardPeople(actor: WebActor, ids: string[], scope: string[]) {
  const people = await peopleByIds(actor.svc, ids);
  const bad = ids.filter((id) => {
    const p = people.find((x) => x.id === id);
    return !p || !inScope(p, scope) || !isRealLearner(p);
  });
  return { people, bad };
}

const enrolledAmong = async (actor: WebActor, trackSlug: string, ids: string[]): Promise<string[]> => {
  const out: string[] = [];
  for (const part of chunk(ids)) {
    const { data } = await actor.svc.from("student_tracks").select("student_id").eq("track_slug", trackSlug).in("student_id", part);
    out.push(...((data ?? []) as { student_id: string }[]).map((r) => r.student_id));
  }
  return out.sort();
};

const completionsAmong = async (actor: WebActor, trackSlug: string, programId: string, ids: string[]): Promise<string[]> => {
  const out: string[] = [];
  for (const part of chunk(ids)) {
    const { data } = await actor.svc.from("track_completions").select("student_id").eq("track_slug", trackSlug).eq("program_id", programId).in("student_id", part);
    out.push(...((data ?? []) as { student_id: string }[]).map((r) => r.student_id));
  }
  return out.sort();
};

// ── Enroll or remove a list of people ───────────────────────────────────────
export const bulkEnrollment: WebActionDef = {
  kind: "bulk_enrollment",
  capability: "manage_students",
  readCurrent: (actor, t, p) => enrolledAmong(actor, t.trackSlug as string, strs(p.ids)),
  describeValue: (cur) => `${plural((cur as string[]).length, "of these people")} enrolled now`,
  resourceFor: (t) => `student_tracks:${t.trackSlug}`,
  async execute(actor, t, p) {
    const c = course(t);
    const op = p.op as "enroll" | "unenroll";
    const ids = strs(p.ids);
    const { people, bad } = await guardPeople(actor, ids, scopeOf(t));
    if (bad.length) return { ok: false, error: `${plural(bad.length, "person")} no longer match your programs or are staff accounts, so I applied nothing.`, notWritten: true };
    const enrolledBefore = new Set(await enrolledAmong(actor, c.trackSlug, ids));
    const todo = ids.filter((id) => (op === "enroll" ? !enrolledBefore.has(id) : enrolledBefore.has(id)));
    // Who had a signup allowlist row for this course before. Removing a person
    // deletes theirs, so Undo puts these back.
    const emailOf = new Map(people.map((x) => [x.id, x.email]));
    const onList = new Set(await readAllowlistMatches(actor.svc, c.trackSlug, todo.map((id) => emailOf.get(id) ?? "").filter(Boolean)));
    // Removing a row loses its enrolled-at time. Keep it so Undo can put it back.
    const enrolledAt: Record<string, string> = {};
    if (op === "unenroll") {
      for (const part of chunk(todo)) {
        const { data } = await actor.svc.from("student_tracks").select("student_id, created_at").eq("track_slug", c.trackSlug).in("student_id", part);
        for (const r of (data ?? []) as { student_id: string; created_at: string | null }[]) if (r.created_at) enrolledAt[r.student_id] = r.created_at;
      }
    }
    const { done, failed } = await eachId(todo, (id) =>
      op === "enroll" ? assignStudentTrackCore(actor, id, c.trackSlug, c.programSlug).then(() => undefined) : removeStudentTrackCore(actor, id, c.trackSlug, c.programSlug).then(() => undefined),
    );
    const when = (p.restoreEnrolledAt ?? {}) as Record<string, string>;
    for (const id of done) {
      if (op === "enroll" && when[id]) await actor.svc.from("student_tracks").update({ created_at: when[id] }).eq("student_id", id).eq("track_slug", c.trackSlug);
    }
    const restore = strs(p.restoreAllowlist);
    if (restore.length) await addAllowedEmailsCore(actor, c.trackSlug, restore);
    if (done.length === 0 && failed.length > 0) return { ok: false, error: `Nothing went through (${failed[0].error}).` };
    const allowlisted = done.map((id) => emailOf.get(id) ?? "").filter((e) => onList.has(e));
    const verb = op === "enroll" ? "Enrolled" : "Removed";
    const prep = op === "enroll" ? "in" : "from";
    return {
      ok: true,
      summary: [
        `${verb} ${plural(done.length, "person")} ${prep} ${c.courseName}.`,
        todo.length < ids.length ? `${ids.length - todo.length} already ${op === "enroll" ? "enrolled" : "not enrolled"}, left alone.` : "",
        failed.length ? `${failed.length} failed and were left as they were.` : "",
      ].filter(Boolean).join(" "),
      programId: c.programId,
      before: { enrolled: [...enrolledBefore] },
      after: { done, failed: failed.length, failures: failed.map((f) => ({ id: f.id, email: emailOf.get(f.id), error: f.error })), allowlisted, enrolledAt },
      rowCount: done.length,
    };
  },
  undo(t, p, res) {
    const after = res.after as { done?: string[]; allowlisted?: string[]; enrolledAt?: Record<string, string> } | null;
    const done = strs(after?.done);
    if (done.length === 0) return null;
    return {
      kind: "bulk_enrollment",
      target: t,
      proposed: { op: p.op === "enroll" ? "unenroll" : "enroll", ids: done, restoreAllowlist: strs(after?.allowlisted), restoreEnrolledAt: after?.enrolledAt ?? {} },
    };
  },
};

// ── Signup allowlist ────────────────────────────────────────────────────────
const slackAllowlist = ACTIONS.allowlist_add;
export const allowlistAdd: WebActionDef = {
  kind: "allowlist_add",
  capability: slackAllowlist.capability,
  readCurrent: slackAllowlist.readCurrent,
  describeValue: slackAllowlist.describeValue,
  resourceFor: slackAllowlist.resourceFor,
  execute: slackAllowlist.execute,
  undo(t, _p, res) {
    const added = strs((res.after as { added?: string[] } | null)?.added);
    return added.length ? { kind: "allowlist_remove", target: t, proposed: { emails: added } } : null;
  },
};

export const allowlistRemove: WebActionDef = {
  kind: "allowlist_remove",
  capability: "manage_students",
  readCurrent: (actor, t, p) => readAllowlistMatches(actor.svc, t.trackSlug as string, strs(p.emails)),
  describeValue: (cur) => `${plural((cur as string[]).length, "of these emails")} on the allowlist now`,
  resourceFor: (t) => `allowed_signup_emails:${t.trackSlug}`,
  async execute(actor, t, p) {
    const res = await removeAllowedEmailsCore(actor, t.trackSlug as string, strs(p.emails));
    return { ok: true, summary: `Took ${plural(res.removed, "email")} back off the ${t.courseName} allowlist.`, programId: t.programId as string, before: null, after: { removed: res.removed }, rowCount: res.removed };
  },
  undo: () => null,
};

// ── Certificates ────────────────────────────────────────────────────────────
export const certificateIssue: WebActionDef = {
  kind: "certificate_issue",
  capability: "access_admin_panel",
  readCurrent: (actor, t, p) => completionsAmong(actor, t.trackSlug as string, t.programId as string, strs(p.ids)),
  describeValue: (cur) => `${plural((cur as string[]).length, "of these people")} already hold a certificate`,
  resourceFor: (t) => `track_completions:${t.trackSlug}`,
  async execute(actor, t, p) {
    const c = course(t);
    const ids = strs(p.ids);
    const { bad } = await guardPeople(actor, ids, scopeOf(t));
    if (bad.length) return { ok: false, error: `${plural(bad.length, "person")} no longer match your programs or are staff accounts, so I issued nothing.`, notWritten: true };
    const had = new Set(await completionsAmong(actor, c.trackSlug, c.programId, ids));
    const res = await issueCertificatesBulk(ids, c.trackSlug, c.programSlug, { skipEmail: p.sendEmail !== true });
    const nowHave = new Set(await completionsAmong(actor, c.trackSlug, c.programId, ids));
    const created = ids.filter((id) => nowHave.has(id) && !had.has(id));
    if (res.issued === 0 && res.failed.length > 0) return { ok: false, error: `Nothing went through (${res.failed[0].error}).` };
    return {
      ok: true,
      summary: `Issued ${plural(res.issued, "certificate")} for ${c.courseName}.${res.skipped ? ` ${res.skipped} already had one.` : ""}${res.emailed ? ` Emailed ${res.emailed}.` : " No email was sent."}${res.failed.length ? ` ${res.failed.length} failed.` : ""}`,
      programId: c.programId,
      before: { alreadyHad: [...had] },
      after: { created, emailed: res.emailed, failed: res.failed.length },
      rowCount: created.length,
    };
  },
  undo(t, _p, res) {
    const created = strs((res.after as { created?: string[] } | null)?.created);
    return created.length ? { kind: "certificate_revoke", target: t, proposed: { ids: created } } : null;
  },
};

export const certificateRevoke: WebActionDef = {
  kind: "certificate_revoke",
  capability: "access_admin_panel",
  readCurrent: (actor, t, p) => completionsAmong(actor, t.trackSlug as string, t.programId as string, strs(p.ids)),
  describeValue: (cur) => `${plural((cur as string[]).length, "of these people")} hold a certificate now`,
  resourceFor: (t) => `track_completions:${t.trackSlug}`,
  async execute(actor, t, p) {
    const c = course(t);
    const { done, failed } = await eachId(strs(p.ids), (id) => revokeCompletion(id, c.trackSlug, c.programSlug).then(() => undefined));
    if (done.length === 0 && failed.length > 0) return { ok: false, error: failed[0].error };
    return { ok: true, summary: `Took back ${plural(done.length, "certificate")} for ${c.courseName}.`, programId: c.programId, before: null, after: { done }, rowCount: done.length };
  },
  undo: () => null,
};

export const certificateEmail: WebActionDef = {
  kind: "certificate_email",
  capability: "access_admin_panel",
  readCurrent: (actor, t, p) => completionsAmong(actor, t.trackSlug as string, t.programId as string, strs(p.ids)),
  describeValue: (cur) => `${plural((cur as string[]).length, "of these people")} hold a certificate now`,
  resourceFor: (t) => `track_completions:${t.trackSlug}:email`,
  async execute(actor, t, p) {
    const c = course(t);
    const ids = strs(p.ids);
    const { bad } = await guardPeople(actor, ids, scopeOf(t));
    if (bad.length) return { ok: false, error: `${plural(bad.length, "person")} no longer match your programs or are staff accounts, so I sent nothing.`, notWritten: true };
    const res = await sendCertificateEmailsBulk(ids, c.trackSlug, c.programSlug);
    if (res.sent === 0 && res.failed.length > 0) return { ok: false, error: `No email went out (${res.failed[0].error}).` };
    return { ok: true, summary: `Emailed the certificate link to ${plural(res.sent, "person")}.${res.failed.length ? ` ${res.failed.length} failed.` : ""}`, programId: c.programId, before: null, after: { sent: res.sent, failed: res.failed.length }, rowCount: res.sent };
  },
  undo: () => null,
};

// ── Fix a name ──────────────────────────────────────────────────────────────
type Names = { first: string; last: string };
const namesOf = async (actor: WebActor, id: string): Promise<Names | null> => {
  const [p] = await peopleByIds(actor.svc, [id]);
  return p ? { first: p.firstName, last: p.lastName } : null;
};

export const nameFix: WebActionDef = {
  kind: "name_fix",
  capability: "manage_students",
  readCurrent: (actor, t) => namesOf(actor, t.studentId as string),
  describeValue: (cur) => (cur ? `the name now reads ${(cur as Names).first} ${(cur as Names).last}` : "the person no longer exists"),
  resourceFor: (t) => `students:${t.studentId}:name`,
  async execute(actor, t, p) {
    const id = t.studentId as string;
    const { people, bad } = await guardPeople(actor, [id], scopeOf(t));
    if (bad.length) return { ok: false, error: "That person is no longer in your programs, so I changed nothing.", notWritten: true };
    const before = { first: people[0].firstName, last: people[0].lastName };
    if (typeof p.first === "string") await updateStudentAction(id, "first_name", p.first);
    if (typeof p.last === "string") await updateStudentAction(id, "last_name", p.last);
    const after = (await namesOf(actor, id)) ?? before;
    return { ok: true, summary: `Updated the name to ${after.first} ${after.last}. Certificates and Zoom use it from now on.`, programId: (t.programId as string | null) ?? null, before, after, rowCount: 1 };
  },
  undo(t, p, res) {
    const before = res.before as Names;
    // A name cannot be blanked, so only a field that had a value comes back.
    const back: Obj = {};
    if (typeof p.first === "string" && before.first) back.first = before.first;
    if (typeof p.last === "string" && before.last) back.last = before.last;
    return Object.keys(back).length ? { kind: "name_fix", target: t, proposed: back } : null;
  },
};

// ── Resend the course invite email ──────────────────────────────────────────
const inviteStatus = async (actor: WebActor, trackSlug: string, email: string) => {
  const { data } = await actor.svc.from("invites").select("status, sent_at, email").eq("track_slug", trackSlug).ilike("email", emailPattern(email));
  const [r] = sameEmail(data as { status: string | null; sent_at: string | null; email: string }[] | null, email);
  return r ? { status: r.status, sentAt: r.sent_at } : null;
};

export const loginInvite: WebActionDef = {
  kind: "login_invite",
  capability: "manage_students",
  readCurrent: (actor, t) => inviteStatus(actor, t.trackSlug as string, t.email as string),
  describeValue: (cur) => (cur ? `the invite is now marked ${(cur as { status: string }).status}` : "there is no invite on record now"),
  resourceFor: (t) => `invites:${t.trackSlug}`,
  async execute(actor, t) {
    const c = course(t);
    const email = t.email as string;
    // Checked again here: the stored card is trusted only as far as the scope allows.
    if (!(await emailKnownInScope(actor.svc, email, c.trackSlug, scopeOf(t)))) {
      return { ok: false, error: "That email isn't a learner, invite or sign-up entry in your programs, so I sent nothing.", notWritten: true };
    }
    const res = await sendTestInvite(c.trackSlug, email);
    if (!res.ok) return { ok: false, error: res.error ?? "The email did not send.", notWritten: true };
    return { ok: true, summary: `Sent the ${c.courseName} invite email to ${email}.`, programId: c.programId, before: null, after: { sent: true }, rowCount: 1 };
  },
  undo: () => null,
};

export const WEB_DEFS_NEW: Record<string, WebActionDef> = {
  bulk_enrollment: bulkEnrollment,
  allowlist_add: allowlistAdd,
  allowlist_remove: allowlistRemove,
  certificate_issue: certificateIssue,
  certificate_revoke: certificateRevoke,
  certificate_email: certificateEmail,
  name_fix: nameFix,
  login_invite: loginInvite,
};
