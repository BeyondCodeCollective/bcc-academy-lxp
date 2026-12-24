import type { SupabaseClient } from "@supabase/supabase-js";
import { chunk } from "../shared";
import { emailPattern, sameEmail } from "@/lib/email-match";

// Who a bulk action may touch. Staff and test accounts are never enrolled,
// removed or given certificates in bulk (same rule as every admin count), and a
// person must belong to a program in the scope the request resolved to. A
// super-admin on the BCC host therefore cannot touch a BGC learner.

export type Person = {
  id: string;
  email: string;
  name: string;
  firstName: string;
  lastName: string;
  programId: string | null;
  role: string | null;
  isTest: boolean;
  isStaff: boolean;
};

const COLS = "id, email, first_name, last_name, program_id, role, is_test, is_staff";
type Raw = { id: string; email: string | null; first_name: string | null; last_name: string | null; program_id: string | null; role: string | null; is_test: boolean | null; is_staff: boolean | null };

const toPerson = (r: Raw): Person => ({
  id: r.id,
  email: (r.email ?? "").toLowerCase(),
  firstName: r.first_name ?? "",
  lastName: r.last_name ?? "",
  name: [r.first_name, r.last_name].filter(Boolean).join(" ").trim() || r.email || "Unknown",
  programId: r.program_id,
  role: r.role,
  isTest: r.is_test === true,
  isStaff: r.is_staff === true,
});

export async function peopleByIds(svc: SupabaseClient, ids: string[]): Promise<Person[]> {
  const out: Person[] = [];
  for (const part of chunk([...new Set(ids)])) {
    const { data } = await svc.from("students").select(COLS).in("id", part);
    out.push(...((data ?? []) as Raw[]).map(toPerson));
  }
  return out;
}

export async function peopleByEmails(svc: SupabaseClient, emails: string[]): Promise<Person[]> {
  const out: Person[] = [];
  for (const part of chunk([...new Set(emails.map((e) => e.trim().toLowerCase()))])) {
    const { data } = await svc.from("students").select(COLS).in("email", part);
    out.push(...((data ?? []) as Raw[]).map(toPerson));
  }
  return out;
}

export const inScope = (p: Person, scopeProgramIds: string[]) => !!p.programId && scopeProgramIds.includes(p.programId);
export const isRealLearner = (p: Person) => !p.isTest && !p.isStaff && (p.role === null || p.role === "student");

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const cleanEmails = (raw: string[] | undefined): string[] => [...new Set((raw ?? []).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL.test(e)))];

/** Splits wanted emails into people we can act on and reasons for the rest. */
export function sortPeople(wanted: string[], found: Person[], scopeProgramIds: string[]) {
  const byEmail = new Map(found.map((p) => [p.email, p]));
  const ok: Person[] = [];
  const noAccount: string[] = [];
  const outOfScope: string[] = [];
  const notLearner: string[] = [];
  for (const e of wanted) {
    const p = byEmail.get(e);
    if (!p) noAccount.push(e);
    else if (!inScope(p, scopeProgramIds)) outOfScope.push(e);
    else if (!isRealLearner(p)) notLearner.push(e);
    else ok.push(p);
  }
  return { ok, noAccount, outOfScope, notLearner };
}

/** "Skipped: 2 with no account (a@b.org, c@d.org), 1 outside your programs." */
export function skippedText(s: { noAccount: string[]; outOfScope: string[]; notLearner: string[] }): string {
  const bit = (n: number, what: string, list: string[]) => (n ? `${n} ${what}${n <= 5 ? ` (${list.join(", ")})` : ""}` : "");
  const parts = [
    bit(s.noAccount.length, "with no account yet", s.noAccount),
    bit(s.outOfScope.length, "outside your programs", s.outOfScope),
    bit(s.notLearner.length, "who are staff or test accounts", s.notLearner),
  ].filter(Boolean);
  return parts.length ? `Skipped: ${parts.join(", ")}.` : "";
}

/**
 * An email may get an invite only if it already belongs to this course's world:
 * a student in the request's programs, or an invite or sign-up-list row for this
 * course. Stops the assistant from emailing arbitrary addresses.
 */
export async function emailKnownInScope(svc: SupabaseClient, email: string, trackSlug: string, scopeProgramIds: string[]): Promise<boolean> {
  const e = email.trim().toLowerCase();
  if (!e) return false;
  const [person] = await peopleByEmails(svc, [e]);
  if (person && inScope(person, scopeProgramIds)) return true;
  const { data: inv } = await svc.from("invites").select("email").eq("track_slug", trackSlug).ilike("email", emailPattern(e));
  if (sameEmail(inv, e).length > 0) return true;
  const { data: al } = await svc.from("allowed_signup_emails").select("email").eq("track_slug", trackSlug).eq("email", e).limit(1);
  return !!al && al.length > 0;
}
