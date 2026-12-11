#!/usr/bin/env node
/**
 * Import a Hivebrite events export into a program's `events` table.
 *
 *   node --env-file=.env.local scripts/import-hivebrite-events.mjs <export.json|export.csv> <program-slug>
 *   node --env-file=.env.local scripts/import-hivebrite-events.mjs <export.json|export.csv> <program-slug> --apply
 *
 * DRY RUN by default: prints what would be created and writes nothing. Add
 * --apply to write. Idempotent on (program_id, slug): a row that already exists
 * is skipped, never overwritten, so re-running after an admin edited an event
 * is safe. Events that already ended import as status 'closed'; future ones as
 * 'open'. Registrations and attendees are not imported.
 *
 * HOW TO GET THE EXPORT (Hivebrite admin, while access lasts, shut-off is
 * 2027-03-01): Admin panel > Events > open the events list > Export (CSV).
 * If the list export lacks descriptions or images, ask Hivebrite support for a
 * full events export, or use Admin > Settings > API to pull /api/admin/v1/events
 * as JSON. Either file works here. Columns are matched by name with aliases
 * (see scripts/lib/hivebrite-events.mjs); the script reports any row it cannot
 * read. Cover images must be https links; they are linked, not copied, so
 * re-host them before Hivebrite goes away: run scripts/backfill-event-covers.mjs
 * after the import (it swaps Hivebrite links for public Blob copies).
 *
 * NO LOGIN NEEDED: scripts/scrape-hivebrite-events.mjs reads the public pages
 * (listing + detail JSON-LD) into the same JSON shape and downloads every cover.
 * Events imported here take LXP registrations; for events still run in Hivebrite
 * keep them out of prod (or draft) until registration is pointed at the right place.
 */

import { readFileSync } from "node:fs";
import { mapRow, parseExport } from "./lib/hivebrite-events.mjs";

const URL_BASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const [file, programSlug] = args.filter((a) => !a.startsWith("--"));
if (!file || !programSlug) {
  console.error("Usage: import-hivebrite-events.mjs <export.json|csv> <program-slug> [--apply]");
  process.exit(2);
}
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

const [program] = await rest(`programs?select=id,slug&slug=eq.${encodeURIComponent(programSlug)}`);
if (!program) {
  console.error(`No program with slug "${programSlug}".`);
  process.exit(2);
}

const records = parseExport(readFileSync(file, "utf8"), file);
const mapped = [];
const problems = [];
records.forEach((r, i) => {
  const m = mapRow(r, { programId: program.id });
  if (m.error) problems.push(`row ${i + 1}: ${m.error}`);
  else mapped.push(m.row);
});

// Slugs must be unique within the file too, or the second row would silently vanish.
const seen = new Set();
for (const r of mapped) {
  let slug = r.slug, n = 2;
  while (seen.has(slug)) slug = `${r.slug.slice(0, 60)}-${n++}`;
  seen.add(slug);
  r.slug = slug;
}

const existing = new Set(
  (await rest(`events?select=slug&program_id=eq.${program.id}&slug=in.(${mapped.map((r) => encodeURIComponent(r.slug)).join(",") || "x"})`)).map((e) => e.slug),
);
const fresh = mapped.filter((r) => !existing.has(r.slug));

console.log(`${apply ? "APPLY" : "DRY RUN"} · program ${programSlug} · ${records.length} rows read`);
for (const r of mapped) {
  console.log(`  ${existing.has(r.slug) ? "skip (exists)" : "create       "}  ${r.status.padEnd(6)}  ${r.starts_at.slice(0, 10)}  ${r.slug}  [${r.format ?? "-"}] ${r.categories.join("|")}`);
}
for (const p of problems) console.log(`  unreadable: ${p}`);
const hotlinked = mapped.filter((r) => r.cover_image_url && /cloudfront\.net|hivebrite|shrine_store/i.test(r.cover_image_url));
if (hotlinked.length) console.log(`  warning: ${hotlinked.length} cover(s) still point at Hivebrite; run backfill-event-covers.mjs --apply to re-host them.`);
console.log(`${fresh.length} to create, ${existing.size} already present, ${problems.length} unreadable.`);

if (apply && fresh.length) {
  await rest("events?on_conflict=program_id,slug", {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify(fresh),
  });
  console.log(`Created ${fresh.length} events.`);
} else if (!apply) {
  console.log("Nothing written. Re-run with --apply to create them.");
}
