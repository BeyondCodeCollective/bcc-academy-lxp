#!/usr/bin/env node
/**
 * Contacts hub backfill (#1422, docs/design/contacts-hub.md section 5).
 *
 *   node --env-file=.env.local scripts/backfill-contacts.mjs --dry-run
 *   node --env-file=.env.local scripts/backfill-contacts.mjs --apply
 *
 * Dry run is the default and writes nothing: it prints, per brand and source,
 * how many rows and distinct emails it would record, how many are minors, and
 * how many unique contacts that adds up to per brand. --apply writes through
 * the upsert_contact function (so re-runs are idempotent) and REFUSES to run
 * against production. v1 infers no consent: everything lands as 'unknown' and
 * no sync event is enqueued.
 *
 * Sources, in the design's order: students (not is_test), event parents,
 * application submissions, public survey responses, allowlist, invites.
 * Event attendees (the children) are never read.
 */

const PROD_REF = "qrtvbclbrumsrwbugvrr";
const BASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!BASE || !KEY) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(2);
}
const apply = process.argv.includes("--apply");
if (apply && process.argv.includes("--dry-run")) {
  console.error("Pick one: --dry-run or --apply.");
  process.exit(2);
}
if (apply && BASE.includes(PROD_REF)) {
  console.error("Refusing --apply against production. Prod backfill waits for Fonz's consent and minors answers.");
  process.exit(2);
}
console.log(`${apply ? "APPLY" : "DRY RUN"} against ${new URL(BASE).host}`);

const headers = { apikey: KEY, Authorization: `Bearer ${KEY}` };

const absent = [];
async function rows(table, select) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const res = await fetch(`${BASE}/rest/v1/${table}?select=${encodeURIComponent(select)}`, {
      headers: { ...headers, Range: `${from}-${from + 999}`, "Range-Unit": "items" },
    });
    const body = await res.json();
    if (!Array.isArray(body)) {
      // A table or column this project does not have (staging carries a partial schema): report, do not crash.
      if (body?.code === "PGRST205" || body?.code === "42703" || body?.code === "42P01") {
        absent.push(`${table} (${body.message})`);
        return [];
      }
      throw new Error(`${table}: ${JSON.stringify(body).slice(0, 200)}`);
    }
    out.push(...body);
    if (body.length < 1000) return out;
  }
}

const norm = (e) => String(e ?? "").trim().toLowerCase();
const validEmail = (e) => norm(e).includes("@") && norm(e).indexOf("@") > 0;
const first = (full) => (full ? String(full).trim().split(/\s+/)[0] : null);
const rest = (full) => {
  const p = full ? String(full).trim().split(/\s+/) : [];
  return p.length > 1 ? p.slice(1).join(" ") : null;
};
function under18(dob) {
  if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return false;
  const now = new Date();
  const cutoff = new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate()));
  return new Date(dob.slice(0, 10) + "T00:00:00Z") > cutoff;
}

const programs = await rows("programs", "id,slug,org");
const byId = new Map(programs.map((p) => [p.id, p]));
const bySlug = new Map(programs.map((p) => [p.slug, p]));
const brandOf = (p) => (p && (p.org === "bgc" ? "bgc" : "bcc")) || null;

// Each candidate: brand, email, names, role, program id, source, minor flag.
const candidates = [];
const skipped = { noBrand: 0, badEmail: 0, test: 0 };
function add(c) {
  if (!validEmail(c.email)) return void skipped.badEmail++;
  if (!c.brand) return void skipped.noBrand++;
  candidates.push(c);
}

for (const s of await rows("students", "id,email,first_name,last_name,role,program_id,date_of_birth,zip,is_staff,is_test")) {
  if (s.is_test) { skipped.test++; continue; }
  const p = byId.get(s.program_id);
  add({
    brand: brandOf(p), email: s.email, first: s.first_name, last: s.last_name, zip: s.zip,
    role: s.is_staff ? "staff" : "learner", programId: s.program_id, studentId: s.id,
    minor: under18(s.date_of_birth), src: ["signup", "students", s.id], label: "students",
  });
}
for (const r of await rows("event_registrations", "id,program_id,parent_first_name,parent_last_name,parent_email,parent_phone,city_state,zip")) {
  add({
    brand: brandOf(byId.get(r.program_id)), email: r.parent_email, first: r.parent_first_name, last: r.parent_last_name,
    phone: r.parent_phone, cityState: r.city_state, zip: r.zip, role: "registrant", programId: r.program_id,
    minor: false, src: ["event_registration", "event_registrations", r.id], label: "event_registrations (parents)",
  });
}
const apps = new Map((await rows("applications", "id,program_id")).map((a) => [a.id, a.program_id]));
for (const a of await rows("application_submissions", "id,application_id,email,full_name")) {
  const pid = apps.get(a.application_id);
  add({
    brand: brandOf(byId.get(pid)), email: a.email, first: first(a.full_name), last: rest(a.full_name), role: "applicant",
    programId: pid, minor: false, src: ["application", "application_submissions", a.id], label: "application_submissions",
  });
}
for (const r of await rows("public_survey_responses", "id,program_id,email,full_name")) {
  add({
    brand: brandOf(byId.get(r.program_id)), email: r.email, first: first(r.full_name), last: rest(r.full_name), role: "other",
    programId: r.program_id, minor: false, src: ["survey", "public_survey_responses", r.id], label: "public_survey_responses",
  });
}
for (const r of await rows("allowed_signup_emails", "email,program_slug")) {
  const p = bySlug.get(r.program_slug);
  add({
    brand: brandOf(p), email: r.email, role: "learner", programId: p?.id ?? null,
    minor: false, src: ["allowlist", "allowed_signup_emails", `${norm(r.email)}:${r.program_slug}`], label: "allowed_signup_emails",
  });
}
for (const r of await rows("invites", "id,email,program_slug")) {
  const p = bySlug.get(r.program_slug);
  add({
    brand: brandOf(p), email: r.email, role: "learner", programId: p?.id ?? null,
    minor: false, src: ["invite", "invites", r.id], label: "invites",
  });
}

// Report.
const table = {};
const unique = { bcc: new Set(), bgc: new Set() };
const uniqueMinor = { bcc: new Set(), bgc: new Set() };
for (const c of candidates) {
  const key = `${c.brand} | ${c.label}`;
  const t = (table[key] ??= { rows: 0, emails: new Set(), minors: 0 });
  t.rows++;
  t.emails.add(norm(c.email));
  if (c.minor) t.minors++;
  unique[c.brand].add(norm(c.email));
  if (c.minor) uniqueMinor[c.brand].add(norm(c.email));
}
console.log("\nbrand | source".padEnd(46), "rows".padStart(7), "distinct emails".padStart(17), "minors".padStart(8));
for (const k of Object.keys(table).sort()) {
  const t = table[k];
  console.log(k.padEnd(45), String(t.rows).padStart(7), String(t.emails.size).padStart(17), String(t.minors).padStart(8));
}
console.log("\nUnique contacts after dedupe (brand, lowercase email):");
for (const b of ["bcc", "bgc"]) console.log(`  ${b}: ${unique[b].size} contacts, ${uniqueMinor[b].size} flagged minor (never queued)`);
const both = [...unique.bcc].filter((e) => unique.bgc.has(e)).length;
console.log(`  emails in both brands (two contacts each): ${both}`);
if (absent.length) console.log(`Not present in this project (counted as 0): ${absent.join("; ")}`);
console.log(`Skipped: ${skipped.test} test students, ${skipped.badEmail} bad emails, ${skipped.noBrand} with no program/brand`);

if (!apply) {
  console.log("\nDry run: nothing written.");
  process.exit(0);
}

let ok = 0, failed = 0;
for (const c of candidates) {
  const res = await fetch(`${BASE}/rest/v1/rpc/upsert_contact`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      p_brand: c.brand, p_email: c.email, p_first_name: c.first ?? null, p_last_name: c.last ?? null,
      p_phone: c.phone ?? null, p_city_state: c.cityState ?? null, p_zip: c.zip ?? null, p_role: c.role,
      p_student_id: c.studentId ?? null, p_is_minor: c.minor, p_is_test: false,
      p_source_type: c.src[0], p_source_table: c.src[1], p_source_ref: c.src[2],
      p_program_id: c.programId ?? null, p_consent_snapshot: null,
    }),
  });
  if (res.ok) ok++;
  else { failed++; if (failed <= 5) console.error("failed:", (await res.text()).slice(0, 200)); }
}
console.log(`\nWrote ${ok} source rows, ${failed} failed.`);
process.exit(failed ? 1 : 0);
