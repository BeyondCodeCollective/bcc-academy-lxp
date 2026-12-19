import { jsonSchema, tool } from "ai";
import {
  LEARNER_NOTE, type AssistantContext, checkWindow, dateOnly, fullName, pageAll, setTable, startOf, type Window,
} from "./shared";

// Event headcounts and the single-person lookup staff use when someone says
// "I never got my email" or "I can't log in".

const win = (from?: string, to?: string): Window => ({ from, to });

type EventRow = { id: string; title: string; starts_at: string | null; status: string | null; capacity: number | null; program_id: string | null };
type Attendee = { event_id: string; status: string | null; checked_in_at: string | null };

export function eventTools(ctx: AssistantContext) {
  return {
    event_headcounts: tool({
      description:
        "Sign-ups per event (not course): registrations, people signed up, waiting list, checked in, cancelled, capacity. Use for 'how many registered for the Dec 9 event', event sign-up counts, 'sign-ups vs seated'. Matches the Events screen.",
      inputSchema: jsonSchema<{ event?: string; from?: string; to?: string }>({
        type: "object", additionalProperties: false,
        properties: {
          event: { type: "string", description: "Words from the event title. Omit for every event in the window." },
          from: { type: "string", description: "Event start on or after this date, YYYY-MM-DD." },
          to: { type: "string", description: "Event start before this date, YYYY-MM-DD." },
        },
      }),
      execute: async ({ event, from, to }) => {
        ctx.toolsUsed.push("event_headcounts");
        const w = win(from, to);
        const bad = checkWindow(w);
        if (bad) return { error: bad };
        const evs = await pageAll<EventRow>((f, t) => {
          let q = ctx.svc.from("events").select("id, title, starts_at, status, capacity, program_id").in("program_id", ctx.programIds).is("archived_at", null);
          if (from) q = q.gte("starts_at", startOf(from));
          if (to) q = q.lt("starts_at", startOf(to));
          return q.order("starts_at", { ascending: false }).range(f, t);
        }, 300);
        if (evs.error) return { error: "Could not read events." };
        const words = (event ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
        const events = evs.rows.filter((e) => words.every((x) => e.title.toLowerCase().includes(x)));
        if (events.length === 0) return { total: 0, note: "No events match." };
        const ids = events.map((e) => e.id);
        const [regs, atts] = await Promise.all([
          pageAll<{ event_id: string; status: string | null }>((f, t) => ctx.svc.from("event_registrations").select("event_id, status").in("event_id", ids).range(f, t)),
          pageAll<Attendee>((f, t) => ctx.svc.from("event_attendees").select("event_id, status, checked_in_at").in("event_id", ids).range(f, t)),
        ]);
        if (regs.error || atts.error) return { error: "Could not read event sign-ups." };
        const rows = events.map((e) => {
          const r = regs.rows.filter((x) => x.event_id === e.id && x.status !== "cancelled");
          const a = atts.rows.filter((x) => x.event_id === e.id);
          const live = a.filter((x) => x.status !== "cancelled" && !/wait/.test(x.status ?? ""));
          return [
            dateOnly(e.starts_at), e.title, e.status ?? "", r.length, live.length, a.filter((x) => /wait/.test(x.status ?? "")).length,
            a.filter((x) => x.checked_in_at || x.status === "attended").length, a.filter((x) => x.status === "cancelled").length, e.capacity ?? "No limit",
          ] as (string | number)[];
        });
        setTable(ctx, {
          title: "Event sign-ups",
          columns: ["Date", "Event", "Status", "Registrations", "People", "Waiting list", "Checked in", "Cancelled", "Capacity"],
          rows,
          counted: "Registrations = sign-up forms (one per parent or guardian, cancelled ones left out). People = individual attendees on those forms, cancelled and waiting-list ones left out. Checked in = attendees marked attended.",
          filters: ["Archived events are left out.", event ? `Event title contains: ${event}.` : "All events in the window.", ...(events.length >= 300 ? ["Showing the 300 most recent events."] : [])],
          window: w,
          extra: ["The window is the event's start date, not the date people signed up."],
        });
        return { events: rows.length, rows: rows.slice(0, 10) };
      },
    }),

    find_learner: tool({
      description:
        "Look up one person by name or email to see their login and email status: do they have an account, did they ever sign in, was an invite sent or used, are they on the invite list, which events or courses are they signed up for, which reminder emails went out. Use for 'X can't log in', 'X never got the confirmation', 'is X enrolled'. Read-only: it cannot resend or reset anything.",
      inputSchema: jsonSchema<{ query: string }>({
        type: "object", additionalProperties: false, required: ["query"],
        properties: { query: { type: "string", description: "Full name, part of a name, or an email address. At least 3 characters." } },
      }),
      execute: async ({ query }) => {
        ctx.toolsUsed.push("find_learner");
        const term = query.toLowerCase().replace(/[^a-z0-9@.+' _-]/g, "").trim();
        if (term.length < 3) return { error: "Give at least 3 characters of a name or email." };
        const tokens = term.split(/\s+/).filter(Boolean);
        const hit = (...vals: (string | null | undefined)[]) => {
          const hay = vals.filter(Boolean).join(" ").toLowerCase();
          return tokens.every((t) => hay.includes(t));
        };
        const slugs = ctx.courses.map((c) => c.slug);
        const progSlugs = ctx.programs.map((p) => p.slug);
        const like = `%${tokens[0]}%`;

        const [studRes, regRes, allowRes, invRes] = await Promise.all([
          ctx.svc.from("students").select("id, first_name, last_name, email, program_id, is_test, is_staff, created_at, welcome_seen_at, last_seen_at").or(`first_name.ilike.${like},last_name.ilike.${like},email.ilike.${like}`).limit(60),
          ctx.svc.from("event_registrations").select("id, event_id, program_id, parent_first_name, parent_last_name, parent_email, status, created_at, reminder_sent_at").in("program_id", ctx.programIds).or(`parent_first_name.ilike.${like},parent_last_name.ilike.${like},parent_email.ilike.${like}`).limit(60),
          ctx.svc.from("allowed_signup_emails").select("email, track_slug, first_name, last_name").in("track_slug", slugs).or(`email.ilike.${like},first_name.ilike.${like},last_name.ilike.${like}`).limit(60),
          ctx.svc.from("invites").select("email, track_slug, program_slug, status, sent_at, used_at, error").ilike("email", like).limit(60),
        ]);
        type S = { id: string; first_name: string | null; last_name: string | null; email: string | null; program_id: string | null; is_test: boolean | null; is_staff: boolean | null; created_at: string | null; welcome_seen_at: string | null; last_seen_at: string | null };
        const students = ((studRes.data ?? []) as S[]).filter((s) => hit(s.first_name, s.last_name, s.email));
        const studIds = students.map((s) => s.id);
        const enrRes = studIds.length ? await ctx.svc.from("student_tracks").select("student_id, track_slug, created_at").in("student_id", studIds).in("track_slug", slugs) : { data: [] };
        const enr = (enrRes.data ?? []) as { student_id: string; track_slug: string }[];
        const regs = ((regRes.data ?? []) as { id: string; event_id: string; parent_first_name: string | null; parent_last_name: string | null; parent_email: string | null; status: string | null; created_at: string | null; reminder_sent_at: string | null }[]).filter((r) => hit(r.parent_first_name, r.parent_last_name, r.parent_email));
        const allow = ((allowRes.data ?? []) as { email: string; track_slug: string; first_name: string | null; last_name: string | null }[]).filter((a) => hit(a.first_name, a.last_name, a.email));
        const inv = ((invRes.data ?? []) as { email: string; track_slug: string | null; program_slug: string | null; status: string | null; sent_at: string | null; used_at: string | null; error: string | null }[])
          .filter((i) => hit(i.email) && ((i.track_slug && slugs.includes(i.track_slug)) || (i.program_slug && progSlugs.includes(i.program_slug))));

        // A person must connect to this program through a course, event, invite or the invite list.
        const inScope = (s: S) => enr.some((e) => e.student_id === s.id) || (!!s.program_id && ctx.programIds.includes(s.program_id)) || allow.some((a) => a.email.toLowerCase() === (s.email ?? "").toLowerCase()) || inv.some((i) => i.email.toLowerCase() === (s.email ?? "").toLowerCase()) || regs.some((r) => (r.parent_email ?? "").toLowerCase() === (s.email ?? "").toLowerCase());
        const people = new Map<string, { email: string; name: string; student?: S }>();
        for (const s of students.filter(inScope)) if (s.email) people.set(s.email.toLowerCase(), { email: s.email, name: fullName(s), student: s });
        for (const r of regs) if (r.parent_email && !people.has(r.parent_email.toLowerCase())) people.set(r.parent_email.toLowerCase(), { email: r.parent_email, name: fullName({ first_name: r.parent_first_name, last_name: r.parent_last_name }) });
        for (const a of allow) if (!people.has(a.email.toLowerCase())) people.set(a.email.toLowerCase(), { email: a.email, name: fullName(a) });
        for (const i of inv) if (!people.has(i.email.toLowerCase())) people.set(i.email.toLowerCase(), { email: i.email, name: "" });
        if (people.size === 0) return { found: false, note: "Nobody in this program matches that." };

        const list = [...people.values()].slice(0, 8);
        const regIds = regs.map((r) => r.id);
        const [remRes, evRes] = await Promise.all([
          regIds.length ? ctx.svc.from("signup_reminders").select("signup_id, kind").in("signup_id", regIds) : Promise.resolve({ data: [] }),
          regs.length ? ctx.svc.from("events").select("id, title").in("id", [...new Set(regs.map((r) => r.event_id))]) : Promise.resolve({ data: [] }),
        ]);
        const reminders = (remRes.data ?? []) as { signup_id: string; kind: string }[];
        const evTitle = new Map(((evRes.data ?? []) as { id: string; title: string }[]).map((e) => [e.id, e.title]));
        const cname = new Map(ctx.courses.map((c) => [c.slug, c.name]));

        const rows: (string | number)[][] = [];
        for (const p of list) {
          const e = p.email.toLowerCase();
          let signIn = "";
          let confirmed = "";
          if (p.student) {
            try {
              const { data } = await ctx.svc.auth.admin.getUserById(p.student.id);
              signIn = dateOnly(data?.user?.last_sign_in_at);
              confirmed = data?.user?.email_confirmed_at ? "Yes" : "No";
            } catch { /* auth lookup is best effort */ }
          }
          const myInv = inv.filter((i) => i.email.toLowerCase() === e);
          const myRegs = regs.filter((r) => (r.parent_email ?? "").toLowerCase() === e);
          const courses = p.student ? enr.filter((x) => x.student_id === p.student!.id).map((x) => cname.get(x.track_slug) ?? x.track_slug) : [];
          const onList = allow.filter((a) => a.email.toLowerCase() === e).map((a) => cname.get(a.track_slug) ?? a.track_slug);
          let status: string;
          if (p.student?.is_test || p.student?.is_staff) status = "Staff or test account";
          else if (p.student && (signIn || p.student.last_seen_at)) status = `Has signed in (last ${signIn || dateOnly(p.student.last_seen_at)})`;
          else if (p.student) status = "Account exists, never signed in";
          else if (myInv.some((i) => i.used_at)) status = "Used an invite link";
          else if (myInv.some((i) => i.status === "sent")) status = "Invite sent, not used yet";
          else if (myInv.length) status = "Invite created, not sent";
          else if (onList.length) status = "On the invite list, no invite sent";
          else if (myRegs.length) status = "Event sign-up only, no account";
          else status = "No account";
          rows.push([
            p.name || "(no name on file)", p.email, status, confirmed || "n/a", courses.join("; "), onList.join("; "),
            myInv.map((i) => `${i.status}${i.sent_at ? ` ${dateOnly(i.sent_at)}` : ""}${i.used_at ? ", used" : ""}${i.error ? `, error: ${i.error}` : ""}`).join("; "),
            myRegs.map((r) => `${evTitle.get(r.event_id) ?? "Event"}: ${r.status}`).join("; "),
            [...new Set(myRegs.flatMap((r) => reminders.filter((x) => x.signup_id === r.id).map((x) => x.kind)))].join(", "),
          ]);
        }
        ctx.logAccess("assistant_find_learner", rows.length);
        setTable(ctx, {
          title: "Login and email status",
          columns: ["Name", "Email", "Status", "Email confirmed", "Courses", "On invite list for", "Invites", "Event sign-ups", "Reminders sent"],
          rows,
          counted: `People matching "${query}", one row each (${rows.length}${people.size > rows.length ? ` of ${people.size}; narrow the search` : ""}).`,
          filters: ["Only people tied to this program through a course, event, invite or the invite list.", LEARNER_NOTE.replace("are left out", "are labeled, not hidden")],
          window: null,
          extra: ["Reminders sent lists the reminder emails recorded for event sign-ups. This lookup cannot resend an email or reset a login."],
        });
        return { matches: rows.length, rows: rows.map((r) => ({ name: r[0], status: r[2], emailConfirmed: r[3] })) };
      },
    }),
  };
}

