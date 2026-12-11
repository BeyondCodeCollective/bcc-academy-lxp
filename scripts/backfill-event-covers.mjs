#!/usr/bin/env node
/**
 * Give BGC events their real Hivebrite cover images, re-hosted on public Vercel Blob.
 *
 *   node --env-file=.env.local scripts/backfill-event-covers.mjs [covers-dir]
 *   node --env-file=.env.local scripts/backfill-event-covers.mjs [covers-dir] --apply
 *
 * covers-dir holds manifest.json plus the image files it names (default
 * ~/Desktop/bgc-events-covers). Each manifest entry is matched to an events row of
 * program "bgc" by slug, then by normalized title + local date. DRY RUN by default.
 * With --apply it uploads to public Blob (needs BLOB_READ_WRITE_TOKEN) and sets
 * events.cover_image_url, only where it is null or still a Hivebrite/cloudfront link.
 * An existing hand-set cover is never overwritten. Reversible: the log prints each
 * previous value. Nothing else on the row is touched.
 */
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const dir = args.find((a) => !a.startsWith("--")) ?? join(homedir(), "Desktop/bgc-events-covers");
const URL_BASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_BASE || !KEY) { console.error("Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY."); process.exit(2); }
if (apply && !process.env.BLOB_READ_WRITE_TOKEN) { console.error("--apply needs BLOB_READ_WRITE_TOKEN."); process.exit(2); }
if (!existsSync(join(dir, "manifest.json"))) { console.error(`No manifest.json in ${dir}`); process.exit(2); }

const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };
async function rest(path, init = {}) {
  const res = await fetch(`${URL_BASE}/rest/v1/${path}`, { ...init, headers: { ...H, ...(init.headers ?? {}) } });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(body).slice(0, 300)}`);
  return body;
}
const norm = (s) => String(s ?? "").toLowerCase().replace(/^canceled:?\s*/, "").replace(/[^a-z0-9]+/g, " ").trim();
const needsCover = (u) => !u || /cloudfront\.net|hivebrite|wearebgc\.org|shrine_store/i.test(u);

const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const [program] = await rest("programs?select=id&slug=eq.bgc");
if (!program) { console.error('No program "bgc".'); process.exit(2); }
const events = await rest(`events?select=id,slug,title,starts_at,timezone,cover_image_url&program_id=eq.${program.id}`);
const localDate = (e) => new Date(e.starts_at).toLocaleDateString("en-CA", { timeZone: e.timezone || "America/New_York" });

const plan = manifest.map((m) => {
  const hit = events.find((e) => e.slug === m.slug) ?? events.find((e) => norm(e.title) === norm(m.title) && localDate(e) === m.local_date);
  if (!hit) return { m, status: "unmatched" };
  if (!needsCover(hit.cover_image_url)) return { m, hit, status: "keep (has cover)" };
  return { m, hit, status: "set" };
});

console.log(`${apply ? "APPLY" : "DRY RUN"} · ${manifest.length} covers, ${events.length} bgc events in DB`);
for (const p of plan) console.log(`  ${p.status.padEnd(16)} ${p.m.slug}${p.hit ? `  ->  events.slug ${p.hit.slug}` : ""}`);
const todo = plan.filter((p) => p.status === "set");
console.log(`${todo.length} to set, ${plan.filter((p) => p.status.startsWith("keep")).length} kept, ${plan.filter((p) => p.status === "unmatched").length} unmatched (import those events first).`);
if (!apply) { console.log("Nothing written. Re-run with --apply."); process.exit(0); }

const { put } = await import("@vercel/blob");
for (const p of todo) {
  const bytes = readFileSync(join(dir, p.m.file));
  const blob = await put(`event-covers/bgc/${p.hit.slug}.webp`, bytes, { access: "public", contentType: "image/webp", addRandomSuffix: false, allowOverwrite: true });
  await rest(`events?id=eq.${p.hit.id}&program_id=eq.${program.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ cover_image_url: blob.url }) });
  console.log(`  set ${p.hit.slug}: ${p.hit.cover_image_url ?? "(null)"} -> ${blob.url}`);
}
