import { notFound, redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session";
import { getLibrary, getProgress, videoHref } from "@/lib/library/data";
import { startTarget } from "@/lib/library/series-start";

export const dynamic = "force-dynamic";

// There is no series page any more: the episode page is the series home. Old links land on the
// learner's next episode (a temporary redirect, since "next" changes as they watch).
export default async function SeriesPage({ params }: { params: Promise<{ series: string }> }) {
  const { series: slug } = await params;
  const ctx = await getSessionContext();
  const [all, progress] = await Promise.all([getLibrary(), getProgress(ctx?.userId ?? null)]);
  const series = all.find((s) => s.slug === slug);
  if (!series) notFound();
  const target = startTarget(series, progress);
  if (!target) notFound();
  redirect(videoHref(series, target.video));
}
