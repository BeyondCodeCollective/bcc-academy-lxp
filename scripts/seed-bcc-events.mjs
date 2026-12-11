/**
 * Seed the BCC events that wearebcc.org already lists, so learn.wearebcc.org/events
 * is not empty. Copy, times and photos come from the site (wearebcc.org
 * src/v01/content/home.ts); photos are copied into public/images/events/.
 *
 * Usage (dry run is the default):
 *   node --env-file=.env.local scripts/seed-bcc-events.mjs
 *   node --env-file=.env.local scripts/seed-bcc-events.mjs --apply
 *   node --env-file=.env.local scripts/seed-bcc-events.mjs --apply --tbc   (after the date_tbc migration is applied)
 *
 * Idempotent on (program_id, slug): existing rows are never touched. Writes only
 * `events` rows. It registers nobody and sends no email.
 * Undo: delete from events where slug in ('beyond-lab-jan-12','beyond-ready-lab-dec-14','beyond-ready-waitlist') and organizer_name = 'Beyond Code Collective';
 */
const URL_BASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const apply = process.argv.includes("--apply");
const withTbc = process.argv.includes("--tbc");
if (!URL_BASE || !KEY) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(2);
}
const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };
async function rest(path, init = {}) {
  const res = await fetch(`${URL_BASE}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(body).slice(0, 300)}`);
  return body;
}

const BASE = { max_attendees_per_registration: 1, status: "open", capacity: null, waitlist_enabled: false, format: "virtual", location: "Online", organizer_name: "Beyond Code Collective", timezone: "America/New_York", join_url: null };

const EVENTS = [
  {
    program: "catalyst",
    dated: true,
    row: {
      ...BASE,
      slug: "beyond-lab-jan-12",
      title: "Beyond Lab",
      description:
        "A live online workshop on AI and entrepreneurship.\n\nWhen: Tuesday, January 12, 6:00 to 7:30 PM Eastern.\nWhere: online.\nFor: everyone.\n\nFree. Save your seat and we will email you the details.",
      starts_at: "2027-01-12T18:00:00-05:00",
      ends_at: "2027-01-12T19:30:00-05:00",
      categories: ["AI", "Entrepreneurship"],
      cover_image_url: "/images/events/labs.jpg",
    },
  },
  {
    program: "field-ready",
    dated: true,
    row: {
      ...BASE,
      slug: "beyond-ready-lab-dec-14",
      title: "Beyond Ready Lab",
      description:
        "A live online lab for learners who want to gain applied AI skills and learn about the Beyond Ready program.\n\nWhen: Monday, December 14, 12:00 PM Eastern.\nWhere: online.\n\nFree. Save your seat and we will email you the details.",
      starts_at: "2026-12-14T12:00:00-05:00",
      ends_at: null,
      categories: ["AI", "Beyond Ready"],
      cover_image_url: "/images/events/field-ready.jpg",
    },
  },
  {
    // Needs the date_tbc column (migration 20261211000000). Prepared, only written with --tbc.
    program: "field-ready",
    dated: false,
    row: {
      ...BASE,
      slug: "beyond-ready-waitlist",
      title: "Beyond Ready",
      description:
        "Eight weeks to learn to work with AI in the job you already have. Open to people in any role, and free.\n\nStarts: January, exact date to be confirmed.\nLength: 8 weeks.\n\nJoin the waitlist and we will email you the moment the date is set.",
      starts_at: "2027-01-04T12:00:00-05:00",
      ends_at: null,
      categories: ["AI", "Beyond Ready"],
      cover_image_url: "/images/events/field-ready.jpg",
      format: "virtual",
      waitlist_enabled: true,
      capacity: 0,
      date_tbc: true,
    },
  },
];

const programs = await rest("programs?select=id,slug,org&slug=in.(catalyst,field-ready)");
const bySlug = Object.fromEntries(programs.map((p) => [p.slug, p]));
console.log(`${apply ? "APPLY" : "DRY RUN"}${withTbc ? " (+tbc)" : ""}`);

const toWrite = [];
for (const ev of EVENTS) {
  const p = bySlug[ev.program];
  if (!p || p.org !== "bcc") {
    console.log(`  skip     ${ev.row.slug}: program ${ev.program} missing or not org bcc`);
    continue;
  }
  if (!ev.dated && !withTbc) {
    console.log(`  prepared ${ev.row.slug} (date TBC, waitlist). Not written: needs the date_tbc migration, then --tbc.`);
    continue;
  }
  const exists = await rest(`events?select=id&program_id=eq.${p.id}&slug=eq.${encodeURIComponent(ev.row.slug)}`);
  if (exists.length) {
    console.log(`  exists   ${ev.row.slug} (${ev.program}), left alone`);
    continue;
  }
  console.log(`  create   ${ev.row.slug}  ${ev.row.starts_at}  program=${ev.program}`);
  toWrite.push({ program_id: p.id, ...ev.row });
}

if (apply && toWrite.length) {
  const out = await rest("events?on_conflict=program_id,slug", {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
    body: JSON.stringify(toWrite),
  });
  console.log(`Wrote ${out.length} rows:`);
  for (const r of out) console.log(`  ${r.id}  ${r.slug}`);
} else if (!apply) {
  console.log("Nothing written. Re-run with --apply.");
}
