#!/usr/bin/env node
/**
 * Import a GFX1000 header package into the LXP (#1439). Contract: docs/gfx1000-headers.md.
 *
 *   node --env-file=.env.local scripts/import-gfx-headers.mjs <package-dir> [--program <programs.slug>] [--replace]
 *   node --env-file=.env.local scripts/import-gfx-headers.mjs <package-dir> --apply
 *   node scripts/import-gfx-headers.mjs <package-dir> --check     (manifest and image checks only, no database)
 *
 * <package-dir> holds manifest.json plus the art file it names (GFX1000 `atrium_publish.py package`).
 * DRY RUN by default: validates the manifest and image, resolves the target row, prints the plan.
 * With --apply it uploads to the public "landing" bucket (gfx/<slot>/<slug>-<sha12>.<ext>, content
 * addressed) and sets one column on one row:
 *   slot cover          -> track_overrides.cover_image_url   (row keyed by track_slug = program_slug)
 *   slot landing_hero   -> landing_pages.hero_image_url      (row keyed by slug = program_slug)
 * A hand-set image is never overwritten without --replace. The log prints the previous value so the
 * change is reversible. --apply against the production project is refused.
 */
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { decide, storagePath, validateImage, validateManifest } from "./lib/gfx-headers.mjs";

const PROD_REF = "qrtvbclbrumsrwbugvrr";
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const dir = resolve(args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--program") ?? "");
const apply = flag("--apply");
const replace = flag("--replace");

const check = flag("--check");
const BASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const fail = (msg, code = 2) => { console.error(msg); process.exit(code); };
if (!check && (!BASE || !KEY)) fail("Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.");
if (apply && BASE.includes(PROD_REF)) fail("Refusing --apply against the production project. A prod write goes through the admin upload or a reviewed run.");
if (!existsSync(join(dir, "manifest.json"))) fail(`No manifest.json in ${dir}`);

const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };
async function rest(path, init = {}) {
  const res = await fetch(`${BASE}/rest/v1/${path}`, { ...init, headers: { ...H, ...(init.headers ?? {}) } });
  const body = await res.json().catch(() => null);
  if (body?.code === "PGRST205") fail(`This database has no ${path.split("?")[0]} table (schema behind main). Nothing to target.`, 1);
  if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(body).slice(0, 300)}`);
  return body;
}

const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const mErrors = validateManifest(manifest);
if (mErrors.length) fail(`Manifest rejected:\n  ${mErrors.join("\n  ")}`, 1);
const buf = readFileSync(join(dir, manifest.file.name));
const { errors, warnings, info, sha } = validateImage(buf, manifest);
if (errors.length) fail(`Image rejected:\n  ${errors.join("\n  ")}`, 1);

if (check) {
  console.log(`CHECK OK · ${manifest.target.slot} for ${manifest.target.program_slug} · ${info.format} ${info.width}x${info.height}, ${(buf.length / 1024).toFixed(0)}KB, approved by ${manifest.approval.by}`);
  for (const w of warnings) console.log(`  warning ${w}`);
  process.exit(0);
}
const { slot, program_slug: slug } = manifest.target;
const lxpProgram = opt("--program") ?? manifest.target.lxp_program;
let table, column, filter, current, rowLabel;
if (slot === "cover") {
  let rows = await rest(`track_overrides?select=program_id,track_slug,cover_image_url&track_slug=eq.${slug}`);
  if (lxpProgram) {
    const [p] = await rest(`programs?select=id&slug=eq.${lxpProgram}`);
    if (!p) fail(`No program "${lxpProgram}".`, 1);
    rows = rows.filter((r) => r.program_id === p.id);
  }
  if (rows.length === 0) fail(`No course with track_slug "${slug}"${lxpProgram ? ` in ${lxpProgram}` : ""}. Create it in the admin course builder first.`, 1);
  if (rows.length > 1) fail(`track_slug "${slug}" exists in ${rows.length} programs. Pass --program <programs.slug>.`, 1);
  [{ cover_image_url: current }] = rows;
  table = "track_overrides"; column = "cover_image_url";
  filter = `program_id=eq.${rows[0].program_id}&track_slug=eq.${slug}`;
  rowLabel = `course ${slug} (program ${rows[0].program_id})`;
} else {
  const rows = await rest(`landing_pages?select=id,slug,hero_image_url&slug=eq.${slug}`);
  if (rows.length !== 1) fail(`No landing page with slug "${slug}".`, 1);
  current = rows[0].hero_image_url;
  table = "landing_pages"; column = "hero_image_url";
  filter = `id=eq.${rows[0].id}`;
  rowLabel = `landing page ${slug}`;
}

const path = storagePath(manifest, info, sha);
const publicUrl = `${BASE}/storage/v1/object/public/landing/${path}`;
const action = decide(current, publicUrl, replace);
console.log(`${apply ? "APPLY" : "DRY RUN"} · ${BASE.replace("https://", "").split(".")[0]}`);
console.log(`  image   ${info.format} ${info.width}x${info.height}, ${(buf.length / 1024).toFixed(0)}KB, approved by ${manifest.approval.by}`);
for (const w of warnings) console.log(`  warning ${w}`);
console.log(`  target  ${rowLabel}  ${table}.${column}`);
console.log(`  current ${current ?? "(null)"}`);
console.log(`  new     ${publicUrl}`);
console.log(`  action  ${action}`);
if (action === "unchanged" || action.startsWith("keep")) process.exit(action === "unchanged" ? 0 : 1);
if (!apply) { console.log("Nothing written. Re-run with --apply."); process.exit(0); }

const up = await fetch(`${BASE}/storage/v1/object/landing/${path}`, {
  method: "POST",
  headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": info.format === "webp" ? "image/webp" : "image/jpeg", "x-upsert": "true" },
  body: buf,
});
if (!up.ok) fail(`Upload failed: ${up.status} ${(await up.text()).slice(0, 200)}`);
await rest(`${table}?${filter}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ [column]: publicUrl }) });
console.log(`  set ${rowLabel}: ${current ?? "(null)"} -> ${publicUrl}`);
