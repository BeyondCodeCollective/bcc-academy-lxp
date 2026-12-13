#!/usr/bin/env node
/**
 * Scrape the PUBLIC Hivebrite events pages (no login) into an export JSON that
 * import-hivebrite-events.mjs reads, and download every cover image.
 *
 *   node scripts/scrape-hivebrite-events.mjs [out-dir] [--host community.wearebgc.org] [--ids 306220,307469]
 *
 * The listing page only shows upcoming events, so past events are added with
 * --ids, or picked up from <out-dir>/manifest.json (written by an earlier run).
 * Writes <out-dir>/events.json (title, start/end with offset, timezone, location,
 * format, categories, ages, description, cover, source_url) and <out-dir>/<slug>.webp
 * plus manifest.json for scripts/backfill-event-covers.mjs. Read-only against Hivebrite.
 */
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { slugify } from "./lib/hivebrite-events.mjs";
import { sanitizeDescriptionHtml } from "../src/lib/rich-description.ts";

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const host = opt("--host") ?? "community.wearebgc.org";
const out = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--")) ?? join(homedir(), "Desktop/bgc-events-covers");
mkdirSync(out, { recursive: true });

const get = async (u) => { const r = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 (events-import)" } }); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r; };
const decode = (s) => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const TZ = { EST: "America/New_York", EDT: "America/New_York", CST: "America/Chicago", CDT: "America/Chicago", MST: "America/Denver", MDT: "America/Denver", PST: "America/Los_Angeles", PDT: "America/Los_Angeles" };

const ids = new Set((opt("--ids") ?? "").split(",").filter(Boolean));
const listing = await (await get(`https://${host}/events`)).text();
for (const m of listing.matchAll(/\/events\/(\d{4,})/g)) ids.add(m[1]);
const manifestPath = join(out, "manifest.json");
if (existsSync(manifestPath)) for (const m of JSON.parse(readFileSync(manifestPath, "utf8"))) ids.add(String(m.hivebrite_id));

const rows = [];
const manifest = [];
for (const id of [...ids].sort()) {
  const html = await (await get(`https://${host}/events/${id}`)).text();
  const ld = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)].map((m) => { try { return JSON.parse(m[1]); } catch { return null; } }).find((j) => j?.["@type"] === "Event");
  if (!ld) { console.error(`  no Event JSON-LD for ${id}, skipped`); continue; }
  const text = decode(html.replace(/<script.*?<\/script>|<style.*?<\/style>/gs, "").replace(/<[^>]+>/g, "\n")).split("\n").map((l) => l.trim()).filter(Boolean);
  const when = text.find((l) => /\d{1,2}:\d{2}\s?[AP]M\s+[A-Z]{3,4}$/.test(l)) ?? "";
  const tz = TZ[when.match(/([A-Z]{3,4})$/)?.[1] ?? ""] ?? "America/New_York";
  const ci = text.indexOf("Categories"), si = text.indexOf("Share event");
  const chips = ci >= 0 && si > ci ? text.slice(ci + 1, si) : [];
  const ages = chips.find((c) => /^Ages?\s/i.test(c))?.match(/(\d+)\D+(\d+)/);
  const online = chips.some((c) => /^virtual$/i.test(c)), inPerson = chips.some((c) => /in[- ]person/i.test(c));
  const loc = ld.location && ld.location["@type"] !== "VirtualLocation" ? [ld.location.name, ld.location.address?.streetAddress ?? (typeof ld.location.address === "string" ? ld.location.address : null), ld.location.address?.addressLocality].filter(Boolean).join(", ") : "";
  // JSON-LD truncates long descriptions and flattens them; the page body is the
  // full HTML (paragraphs, lists, links, bold). Keep it, reduced to a safe subset.
  // The consent boilerplate Hivebrite appends belongs to its own registration form.
  const block = html.match(/data-testid="event-content">(.*?)<\/div><\/div><\/div><div class="Box/s)?.[1] ?? "";
  const body = sanitizeDescriptionHtml(block)
    .replace(/<p>(?:<strong>)?\**\s*Black Girls Code Communication Policy[\s\S]*$/i, "")
    .replace(/<p>(?:<strong>)?By entering your phone number[\s\S]*?<\/p>/gi, "")
    .trim();
  const cover = Array.isArray(ld.image) ? ld.image[0] : ld.image ?? "";
  const row = {
    title: decode(ld.name).trim(), start: ld.startDate, end: ld.endDate ?? "", timezone: tz, location: loc,
    format: online && inPerson ? "hybrid" : online ? "virtual" : inPerson || loc ? "in_person" : "",
    categories: chips.filter((c) => !/^Ages?\s|^virtual$|in[- ]person/i.test(c)).join("; "),
    age_min: ages?.[1] ?? "", age_max: ages?.[2] ?? "", description: body || decode(ld.description ?? ""), organizer: ld.organizer?.name ?? "",
    cover_image_url: cover, source_url: ld.url ?? `https://${host}/events/${id}`, register_url: ld.offers?.[0]?.url ?? "", hivebrite_id: id,
  };
  const localDate = row.start.slice(0, 10);
  const slug = `${slugify(row.title).slice(0, 50)}-${localDate}`.slice(0, 64);
  if (cover) {
    const buf = Buffer.from(await (await get(cover)).arrayBuffer());
    writeFileSync(join(out, `${slug}.webp`), buf);
    manifest.push({ hivebrite_id: id, title: row.title, local_date: localDate, slug, file: `${slug}.webp`, source: cover });
  }
  rows.push({ ...row, slug });
  console.log(`  ${id}  ${localDate}  ${row.format || "-"}  ${row.title}`);
}
writeFileSync(join(out, "events.json"), JSON.stringify(rows, null, 1));
writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
console.log(`${rows.length} events, ${manifest.length} covers -> ${out}`);
