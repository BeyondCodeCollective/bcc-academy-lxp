import { headers } from "next/headers";
import { permanentRedirect } from "next/navigation";
import { brandForHost, BRAND_ORIGINS } from "@/lib/programs/brand";

type SearchParams = Record<string, string | string[] | undefined>;

/** Local and preview hosts cannot be on the BCC front door, so they never redirect. */
function isDevHost(bareHost: string): boolean {
  return bareHost === "localhost" || bareHost === "127.0.0.1" || bareHost.endsWith(".vercel.app");
}

/**
 * Where a BCC event must be served from, or null to stay put. A BCC event asked for on any
 * host that is not the BCC front door (bccacademy.io, learn.wearebgc.org) would render in
 * the BGC shell with the youth form, so it moves to learn.wearebcc.org. BGC events are never
 * moved: BGC links on bccacademy.io keep working (learn-hosts-cutover.md step 8, later).
 * The reverse (BGC event on the BCC host) cannot occur, getEventBySlug scopes that host to BCC.
 */
export function eventHostRedirect(
  eventOrg: "bcc" | "bgc",
  host: string | null | undefined,
  path: string,
  search: string,
  env?: Record<string, string | undefined>,
): string | null {
  if (eventOrg !== "bcc") return null;
  const bare = (host ?? "").trim().toLowerCase().replace(/:\d+$/, "");
  if (isDevHost(bare)) return null;
  if (brandForHost(bare, env) === "bcc") return null;
  return `${BRAND_ORIGINS.bcc}${path}${search}`;
}

function queryString(sp: SearchParams | undefined): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp ?? {})) {
    for (const val of Array.isArray(v) ? v : v === undefined ? [] : [v]) q.append(k, val);
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** Permanently (308) redirects when the event belongs on another host; otherwise returns. */
export async function redirectEventToItsHost(
  eventOrg: "bcc" | "bgc",
  path: string,
  searchParams?: SearchParams,
): Promise<void> {
  const h = await headers();
  const to = eventHostRedirect(eventOrg, h.get("x-forwarded-host") ?? h.get("host"), path, queryString(searchParams));
  if (to) permanentRedirect(to);
}
