// People hub status model. A person moves through: Allowlisted → Invited →
// Joined → Active. Account-holders (students) carry Joined/Active (derived from
// last_seen_at, in the UI). This module surfaces the PRE-account people —
// allowlisted or invited emails that don't have a student row yet — so the
// roster can show the full pipeline in one place.
//
// Allowlist + invites are keyed by track_slug (the live schema), so we scope by
// the current program's track slugs.

import { createServiceClient } from "@/lib/supabase/server";

export type PendingStatus = "invited" | "allowlisted";

export type PendingPerson = {
  email: string;
  /** Name a partner's roster file supplied, before this person ever signs up.
   *  Without it the roster shows a column of bare addresses and the names
   *  Forte sent are invisible until someone joins. */
  firstName: string;
  lastName: string;
  status: PendingStatus;
  /** Track slugs this person is allowlisted/invited for, within the program. */
  trackSlugs: string[];
  /** True if an invite was sent but not yet used (for "Resend" vs "Send"). */
  inviteSent: boolean;
};

/** Whitespace tokens of a search string, lowercased. */
function tokens(q: string): string[] {
  return q.toLowerCase().split(/\s+/).filter(Boolean);
}

export const PENDING_PAGE_CAP = 50;

/**
 * Search-first view of the pending pipeline: filtered by free text and course,
 * stripped of anyone who already has an account, counted, and capped. The
 * rollup itself still reads the two small allowlist/invite tables on the
 * server (it has to, to merge one person across courses), but only the capped
 * slice ever reaches the browser.
 */
export async function searchPendingPeople(
  trackSlugs: string[],
  query: { q: string; track: string; role: string },
  cap: number = PENDING_PAGE_CAP,
): Promise<{ people: PendingPerson[]; total: number; invited: number; allowlisted: number }> {
  // Pending people have no account yet, so only "all" or "student" can include them.
  if (query.role !== "all" && query.role !== "student") {
    return { people: [], total: 0, invited: 0, allowlisted: 0 };
  }
  const want = tokens(query.q);
  const candidates = (await rollupPending(trackSlugs)).filter((p) => {
    if (query.track !== "all" && !p.trackSlugs.includes(query.track)) return false;
    const hay = `${p.firstName} ${p.lastName} ${p.email}`.toLowerCase();
    return want.every((t) => hay.includes(t));
  });
  if (candidates.length === 0) return { people: [], total: 0, invited: 0, allowlisted: 0 };

  // Anyone who already holds an account is no longer pending.
  const svc = createServiceClient();
  const have = new Set<string>();
  const emails = candidates.map((p) => p.email);
  const chunks: string[][] = [];
  for (let i = 0; i < emails.length; i += 100) chunks.push(emails.slice(i, i + 100));
  const found = await Promise.all(chunks.map((c) => svc.from("students").select("email").in("email", c)));
  for (const r of found) {
    for (const row of (r.data ?? []) as { email: string | null }[]) {
      if (row.email) have.add(row.email.toLowerCase());
    }
  }
  const pending = candidates.filter((p) => !have.has(p.email));
  const invited = pending.filter((p) => p.inviteSent).length;
  return {
    people: pending.slice(0, cap),
    total: pending.length,
    invited,
    allowlisted: pending.length - invited,
  };
}

async function rollupPending(trackSlugs: string[]): Promise<PendingPerson[]> {
  if (trackSlugs.length === 0) return [];
  const svc = createServiceClient();

  const [allowRes, inviteRes] = await Promise.all([
    svc
      .from("allowed_signup_emails")
      .select("email, track_slug, first_name, last_name")
      .in("track_slug", trackSlugs),
    svc
      .from("invites")
      .select("email, track_slug, status")
      .in("track_slug", trackSlugs),
  ]);

  // Build per-email rollup.
  const byEmail = new Map<
    string,
    { tracks: Set<string>; invited: boolean; sent: boolean; firstName: string; lastName: string }
  >();
  const get = (email: string) => {
    const key = email.toLowerCase();
    let e = byEmail.get(key);
    if (!e) {
      e = { tracks: new Set(), invited: false, sent: false, firstName: "", lastName: "" };
      byEmail.set(key, e);
    }
    return e;
  };

  for (const a of (allowRes.data ?? []) as {
    email: string;
    track_slug: string;
    first_name: string | null;
    last_name: string | null;
  }[]) {
    if (!a.email) continue;
    const e = get(a.email);
    e.tracks.add(a.track_slug);
    // First non-empty wins: the same person can be allowlisted for two tracks
    // and only one of those imports may have carried a name.
    if (!e.firstName && a.first_name) e.firstName = a.first_name.trim();
    if (!e.lastName && a.last_name) e.lastName = a.last_name.trim();
  }
  for (const i of (inviteRes.data ?? []) as {
    email: string;
    track_slug: string;
    status: string;
  }[]) {
    if (!i.email) continue;
    const e = get(i.email);
    e.tracks.add(i.track_slug);
    e.invited = true;
    if (i.status === "sent") e.sent = true;
  }

  const out: PendingPerson[] = [];
  for (const [email, e] of byEmail.entries()) {
    out.push({
      email,
      firstName: e.firstName,
      lastName: e.lastName,
      status: e.invited ? "invited" : "allowlisted",
      trackSlugs: Array.from(e.tracks),
      inviteSent: e.sent,
    });
  }
  // Invited first (further along the pipeline), then alphabetical.
  out.sort((a, b) =>
    a.status === b.status ? a.email.localeCompare(b.email) : a.status === "invited" ? -1 : 1,
  );
  return out;
}
