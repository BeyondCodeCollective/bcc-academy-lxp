import { readFile } from "node:fs/promises";
import { join } from "node:path";

// LOCAL PREVIEW ONLY: serves a downloaded cover for the events overlay. 404 in production
// or when no overlay folder is configured. The slug is matched against a strict pattern.
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const dir = process.env.NODE_ENV === "production" ? null : process.env.EVENTS_OVERLAY_DIR;
  const { slug } = await params;
  if (!dir || !/^[a-z0-9-]{1,64}$/.test(slug)) return new Response(null, { status: 404 });
  try {
    return new Response(await readFile(join(dir, `${slug}.webp`)), { headers: { "Content-Type": "image/webp", "Cache-Control": "no-store" } });
  } catch {
    return new Response(null, { status: 404 });
  }
}
