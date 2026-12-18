import { NextResponse, type NextRequest } from "next/server";
import { canSeeLibrary } from "@/lib/library/access";
import { getLibrary } from "@/lib/library/data";

// Old episode URLs used the video's own slug (/library/<series>/<youtube id>). next.config.ts
// rewrites those here so the move to /library/<series>/part-<n> is a real 308 (a page-level
// redirect would stream as a 200 behind the Library loading skeleton). Same visibility rules as
// the pages: a hidden Library or series answers 404, never a redirect that confirms it exists.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ series: string; video: string }> }) {
  const { series: slug, video } = await params;
  const notFound = () => new NextResponse(null, { status: 404 });
  if (!(await canSeeLibrary())) return notFound();
  const series = (await getLibrary()).find((s) => s.slug === slug);
  const i = series?.videos.findIndex((v) => v.slug === video) ?? -1;
  if (!series || i < 0) return notFound();
  const to = req.nextUrl.clone();
  to.pathname = `/library/${series.slug}/part-${i + 1}`;
  to.search = "";
  return NextResponse.redirect(to, 308);
}
