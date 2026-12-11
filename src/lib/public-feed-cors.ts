// CORS for the public events feed: only the brand marketing sites (and
// localhost outside production) may read it from a browser. GET only.

const ALLOWED_ORIGINS = new Set([
  "https://www.wearebcc.org",
  "https://wearebcc.org",
  "https://www.wearebgc.org",
  "https://wearebgc.org",
]);
const LOCAL_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/** True when a browser Origin may call the feed. */
export function isAllowedFeedOrigin(origin: string | null | undefined, dev = process.env.NODE_ENV !== "production"): boolean {
  if (!origin) return false;
  return ALLOWED_ORIGINS.has(origin) || (dev && LOCAL_ORIGIN_RE.test(origin));
}

/** CORS headers for a request origin. `Vary: Origin` always, since the answer depends on it. */
export function feedCorsHeaders(origin: string | null | undefined, dev?: boolean): Record<string, string> {
  const h: Record<string, string> = { "Access-Control-Allow-Methods": "GET, OPTIONS", Vary: "Origin" };
  if (isAllowedFeedOrigin(origin, dev)) h["Access-Control-Allow-Origin"] = origin as string;
  return h;
}
