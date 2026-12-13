import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { decide, sniffImage, storagePath, validateImage, validateManifest } from "../../scripts/lib/gfx-headers.mjs";

function webpVp8x(w: number, h: number, extra = 0) {
  const b = Buffer.alloc(30 + extra);
  b.write("RIFF", 0, "latin1"); b.writeUInt32LE(b.length - 8, 4); b.write("WEBP", 8, "latin1"); b.write("VP8X", 12, "latin1");
  b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3);
  return b;
}
function jpeg(w: number, h: number) {
  const b = Buffer.alloc(30);
  b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[3] = 0xc0; b.writeUInt16BE(17, 4); b[6] = 8;
  b.writeUInt16BE(h, 7); b.writeUInt16BE(w, 9);
  return b;
}
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const good = {
  version: 1, target: { org: "bcc", program_slug: "ai-basics", slot: "cover" },
  file: { name: "x.webp", sha256: "a".repeat(64) }, approval: { status: "approved", by: "Fonz" }, checks: { valid: true },
};

describe("sniffImage", () => {
  it("reads WebP and JPEG sizes", () => {
    expect(sniffImage(webpVp8x(2400, 1600))).toEqual({ format: "webp", width: 2400, height: 1600 });
    expect(sniffImage(jpeg(2400, 1600))).toEqual({ format: "jpeg", width: 2400, height: 1600 });
  });
  it("rejects other formats", () => {
    expect(sniffImage(Buffer.from("\x89PNG\r\n\x1a\n0000000000", "latin1"))).toBeNull();
  });
});

describe("validateImage", () => {
  it("passes a 2400x1600 WebP that matches its digest", () => {
    const b = webpVp8x(2400, 1600);
    const r = validateImage(b, { file: { sha256: sha(b) } });
    expect(r.errors).toEqual([]);
  });
  it("flags a changed file, wrong ratio, too wide, too large and non-images", () => {
    const b = webpVp8x(2400, 1600);
    expect(validateImage(b, { file: { sha256: "0".repeat(64) } }).errors.join()).toMatch(/sha256/);
    const sq = webpVp8x(1600, 1600);
    expect(validateImage(sq, { file: { sha256: sha(sq) } }).errors.join()).toMatch(/3:2/);
    const wide = webpVp8x(3000, 2000);
    expect(validateImage(wide, { file: { sha256: sha(wide) } }).errors.join()).toMatch(/2400/);
    const big = webpVp8x(2400, 1600, 9 * 1024 * 1024);
    expect(validateImage(big, { file: { sha256: sha(big) } }).errors.join()).toMatch(/8MB/);
    expect(validateImage(Buffer.from("hello"), {}).errors.join()).toMatch(/JPEG or WebP/);
  });
  it("warns on JPEG without blocking", () => {
    const b = jpeg(2400, 1600);
    const r = validateImage(b, { file: { sha256: sha(b) } });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toHaveLength(1);
  });
});

describe("validateManifest", () => {
  it("accepts the GFX1000 package shape", () => expect(validateManifest(good)).toEqual([]));
  it("requires approval, a known slot and a clean slug", () => {
    expect(validateManifest({ ...good, approval: { status: "draft" } }).join()).toMatch(/approval/);
    expect(validateManifest({ ...good, target: { ...good.target, slot: "banner" } }).join()).toMatch(/slot/);
    expect(validateManifest({ ...good, target: { ...good.target, program_slug: "../x" } }).join()).toMatch(/slug/);
    expect(validateManifest({ ...good, file: { ...good.file, name: "../x.webp" } }).join()).toMatch(/file.name/);
  });
});

describe("decide / storagePath", () => {
  it("never overwrites a hand-set image without --replace", () => {
    expect(decide(null, "u", false)).toBe("set");
    expect(decide("u", "u", false)).toBe("unchanged");
    expect(decide("https://x/storage/v1/object/public/landing/covers/a.webp", "u", false)).toMatch(/^keep/);
    expect(decide("https://x/storage/v1/object/public/landing/covers/a.webp", "u", true)).toBe("replace");
    expect(decide("https://x/storage/v1/object/public/landing/gfx/cover/a-1.webp", "u", false)).toBe("set");
  });
  it("is content addressed", () => {
    expect(storagePath(good, { format: "webp" }, "ab".repeat(32))).toBe("gfx/cover/ai-basics-abababababab.webp");
  });
});
