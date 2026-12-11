// Pure mapping helpers for scripts/import-hivebrite-events.mjs (unit-tested).
// Hivebrite export column names vary by export type, so each field accepts
// several aliases. Unknown columns are ignored.

const ALIASES = {
  title: ["title", "name", "event_name", "event"],
  description: ["description", "details", "body", "summary"],
  start: ["starts_at", "start_at", "start_date", "start", "start_time", "begin", "date"],
  end: ["ends_at", "end_at", "end_date", "end", "end_time"],
  timezone: ["timezone", "time_zone", "tz"],
  location: ["location", "address", "venue", "place"],
  online: ["online", "is_online", "virtual", "is_virtual", "online_event"],
  format: ["format", "event_format", "type"],
  categories: ["categories", "category", "tags", "tag", "event_category"],
  cover: ["cover_image_url", "cover_image", "image_url", "image", "picture", "banner", "banner_url", "ultra_wide", "cover_url", "image_urls"],
  organizer: ["organizer_name", "organizer", "host", "created_by", "owner"],
  slug: ["slug"],
  sourceUrl: ["register_url", "registration_url", "source_url", "url", "link"],
  ageMin: ["age_min", "min_age"],
  ageMax: ["age_max", "max_age"],
};

export const TIMEZONES = ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles"];
const DEFAULT_TZ = "America/New_York";

/** Case-insensitive column lookup across aliases. */
function field(row, key) {
  const lower = Object.fromEntries(Object.entries(row).map(([k, v]) => [k.trim().toLowerCase().replace(/[\s-]+/g, "_"), v]));
  for (const a of ALIASES[key]) {
    const v = lower[a];
    if (v != null && String(v).trim() !== "") return String(v).trim();
  }
  return "";
}

const truthy = (v) => /^(1|true|yes|y|online|virtual)$/i.test(String(v).trim());

export function slugify(s) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Local wall clock in an IANA zone to a UTC ISO string (two-pass offset, handles DST). */
export function zonedToUtc(y, mo, d, h, mi, timeZone) {
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  const offsetAt = (ms) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(new Date(ms));
    const get = (t) => Number(parts.find((p) => p.type === t).value);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute")) - ms;
  };
  let utc = asUtc - offsetAt(asUtc);
  utc = asUtc - offsetAt(utc);
  return new Date(utc).toISOString();
}

/** ISO with an offset/Z is taken as is; a bare date-time is read in `timeZone`. */
export function parseWhen(raw, timeZone) {
  if (!raw) return null;
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
    const t = new Date(raw);
    return Number.isNaN(t.getTime()) ? null : t.toISOString();
  }
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{1,2}):(\d{2}))?/.exec(raw);
  let y, mo, d, h = 0, mi = 0;
  if (m) {
    [y, mo, d] = [m[1], m[2], m[3]].map(Number);
    if (m[4]) [h, mi] = [Number(m[4]), Number(m[5])];
  } else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})\s*(am|pm)?)?/i.exec(raw))) {
    [mo, d, y] = [m[1], m[2], m[3]].map(Number);
    if (m[4]) {
      mi = Number(m[5]);
      h = Number(m[4]);
      const meridiem = (m[6] ?? "").toLowerCase();
      if (meridiem === "pm" && h < 12) h += 12;
      if (meridiem === "am" && h === 12) h = 0;
    }
  } else return null;
  return zonedToUtc(y, mo, d, h, mi, timeZone);
}

/**
 * Map one export row to an `events` insert row, or `{ error }` when it lacks a
 * title or a parseable start. Past events become status 'closed'.
 */
export function mapRow(row, { programId, now = Date.now(), draft = false }) {
  const title = field(row, "title");
  if (!title) return { error: "missing title" };
  const tzRaw = field(row, "timezone");
  const timezone = TIMEZONES.includes(tzRaw) ? tzRaw : DEFAULT_TZ;
  const startsAt = parseWhen(field(row, "start"), timezone);
  if (!startsAt) return { error: `unreadable start date for "${title}"` };
  let endsAt = parseWhen(field(row, "end"), timezone);
  if (endsAt && endsAt <= startsAt) endsAt = null;

  const location = field(row, "location");
  const explicit = field(row, "format").toLowerCase().replace(/[\s-]+/g, "_");
  const online = truthy(field(row, "online"));
  const format = ["virtual", "in_person", "hybrid"].includes(explicit)
    ? explicit
    : online
      ? location ? "hybrid" : "virtual"
      : location ? "in_person" : null;

  const slug = (field(row, "slug") ? slugify(field(row, "slug")) : `${slugify(title).slice(0, 50)}-${startsAt.slice(0, 10)}`).slice(0, 64);
  const age = (k) => {
    const n = Number.parseInt(field(row, k), 10);
    return Number.isFinite(n) ? n : null;
  };
  const cover = field(row, "cover");
  const sourceUrl = /^https:\/\//i.test(field(row, "sourceUrl")) ? field(row, "sourceUrl") : "";
  const categories = [...new Set(field(row, "categories").split(/[;,|]/).map((c) => c.trim()).filter(Boolean))].slice(0, 12);
  const past = new Date(endsAt ?? startsAt).getTime() < now;

  return {
    row: {
      program_id: programId,
      slug,
      title,
      description: field(row, "description") || null,
      starts_at: startsAt,
      ends_at: endsAt,
      timezone,
      location: location || null,
      format,
      categories,
      cover_image_url: /^https:\/\//i.test(cover) ? cover : null,
      organizer_name: field(row, "organizer") || null,
      age_min: age("ageMin"),
      age_max: age("ageMax"),
      status: draft ? "draft" : past ? "closed" : "open",
      ...(sourceUrl ? { source_url: sourceUrl, source: "hivebrite" } : {}),
    },
  };
}

/** Small RFC 4180 CSV parser: quoted fields, escaped quotes, newlines inside quotes. */
export function parseCsv(text) {
  const rows = [];
  let row = [], cur = "", q = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x !== "")) rows.push(row);
  const [head, ...body] = rows;
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ""])));
}

/** JSON export: an array, or an object wrapping one under events/data/items/results. */
export function parseExport(text, filename) {
  if (/\.csv$/i.test(filename)) return parseCsv(text);
  const j = JSON.parse(text);
  if (Array.isArray(j)) return j;
  for (const k of ["events", "data", "items", "results"]) if (Array.isArray(j?.[k])) return j[k];
  throw new Error("JSON export must be an array of events, or an object with an events/data/items/results array.");
}
