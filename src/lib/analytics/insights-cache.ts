import { fetchAllInsightsData } from "@/lib/insights-data";
import type { ProgramScope } from "@/lib/programs/scope";

// Cross-request TTL cache for the Analytics overview data (a dozen Supabase
// round trips). Analytics is force-dynamic (program comes from a cookie/header,
// not the URL), so Next can't cache the render, but the underlying numbers move
// on a human timescale and only staff see this. A 60s module-level memo makes
// warm repeat loads skip the database; Fluid Compute reuses function instances,
// so the map survives across requests.
const TTL_MS = 60_000;

type Insights = Awaited<ReturnType<typeof fetchAllInsightsData>>;

const cache = new Map<string, { at: number; promise: Promise<Insights> }>();

export async function getInsightsData(scope: ProgramScope): Promise<Insights> {
  const key = [...scope.ids].sort().join(",");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.promise;

  // Cache the promise (not the value) so concurrent requests share one flight;
  // drop it on failure so an error isn't served for the next minute.
  const promise = fetchAllInsightsData(scope);
  cache.set(key, { at: Date.now(), promise });
  promise.catch(() => cache.delete(key));
  return promise;
}
