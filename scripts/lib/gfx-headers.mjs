/**
 * Pure logic for importing a GFX1000 header package (manifest.json + art file).
 * No network and no filesystem, so it is unit tested. The contract is in
 * docs/gfx1000-headers.md.
 */
import { createHash } from "node:crypto";

export const SLOTS = ["cover", "landing_hero"];
export const MAX_BYTES = 8 * 1024 * 1024;
export const MAX_LONG_EDGE = 2400;
export const MIN_WIDTH = 1600;
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Read format and pixel size from the file header. Returns null if not JPEG or WebP. */
export function sniffImage(buf) {
  if (buf.length > 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") {
    const kind = buf.toString("latin1", 12, 16);
    if (kind === "VP8X" && buf.length >= 30) {
      return { format: "webp", width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    }
    if (kind === "VP8L" && buf.length >= 25 && buf[20] === 0x2f) {
      const b = buf.readUInt32LE(21);
      return { format: "webp", width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
    if (kind === "VP8 " && buf.length >= 30 && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      return { format: "webp", width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
    return null;
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { format: "jpeg", height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

/** Errors block the import; warnings are shown and do not. */
export function validateManifest(m) {
  const errors = [];
  if (!m || typeof m !== "object") return ["manifest.json is not an object"];
  if (m.version !== 1) errors.push(`manifest version must be 1, got ${JSON.stringify(m.version)}`);
  const t = m.target ?? {};
  if (!SLOTS.includes(t.slot)) errors.push(`target.slot must be one of ${SLOTS.join(", ")}`);
  if (!SLUG_RE.test(t.program_slug ?? "")) errors.push("target.program_slug must be lowercase letters, digits and hyphens");
  if (t.lxp_program != null && !SLUG_RE.test(t.lxp_program)) errors.push("target.lxp_program must be a slug when set");
  if (!m.file?.name || /[\\/]/.test(m.file.name)) errors.push("file.name must be a bare file name");
  if (!/^[0-9a-f]{64}$/.test(m.file?.sha256 ?? "")) errors.push("file.sha256 must be a 64 character hex digest");
  if (m.approval?.status !== "approved" || !m.approval?.by) errors.push("approval.status must be approved and approval.by must name a person");
  if (m.checks?.valid !== true) errors.push("checks.valid is not true");
  return errors;
}

export function validateImage(buf, manifest) {
  const errors = [];
  const warnings = [];
  const sha = createHash("sha256").update(buf).digest("hex");
  if (manifest?.file?.sha256 && sha !== manifest.file.sha256) errors.push("sha256 does not match the manifest (file changed after export)");
  if (buf.length > MAX_BYTES) errors.push(`file is ${(buf.length / 1048576).toFixed(1)}MB, limit is 8MB`);
  const info = sniffImage(buf);
  if (!info) return { errors: [...errors, "file is not a JPEG or WebP"], warnings, info: null, sha };
  if (Math.max(info.width, info.height) > MAX_LONG_EDGE) errors.push(`long edge ${Math.max(info.width, info.height)}px is over ${MAX_LONG_EDGE}px`);
  if (info.width < MIN_WIDTH) errors.push(`width ${info.width}px is under ${MIN_WIDTH}px`);
  if (Math.abs(info.width / info.height - 1.5) > 0.01) errors.push(`${info.width}x${info.height} is not 3:2`);
  if (info.format !== "webp") warnings.push("JPEG is accepted; WebP is smaller and is what the admin upload stores");
  return { errors, warnings, info, sha };
}

/** Storage path in the public landing bucket. Content addressed, so a re-run is a no-op. */
export function storagePath(manifest, info, sha) {
  const { slot, program_slug } = manifest.target;
  return `gfx/${slot}/${program_slug}-${sha.slice(0, 12)}.${info.format === "webp" ? "webp" : "jpg"}`;
}

export const isGfxUrl = (u) => typeof u === "string" && /\/landing\/gfx\//.test(u);

/**
 * Decide what to do with the target row. current is the existing image URL.
 * A cover set by hand is kept unless replace is true; a previous GFX import is always replaceable.
 */
export function decide(current, newUrl, replace) {
  if (current === newUrl) return "unchanged";
  if (!current || isGfxUrl(current)) return "set";
  return replace ? "replace" : "keep (hand-set, pass --replace)";
}
