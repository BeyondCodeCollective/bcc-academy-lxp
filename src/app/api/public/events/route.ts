import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { brandForHeaders, programInBrand } from "@/lib/programs/brand";
import { createServiceClient } from "@/lib/supabase/server";
import { getLinkOrigin } from "@/lib/link-origin";
import { rateLimit, getClientIp } from "@/lib/rate-limit";
import { parseEventsQuery, queryEvents, toPublicEvent } from "@/lib/events-directory";

// Public, read-only events feed for a program's own website. Open, non-archived
// events only, in a fixed field set (see toPublicEvent): no attendee or
// registration data is ever selected into the response.

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" };

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { ...CORS, ...headers } });

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: { ...CORS, "Access-Control-Max-Age": "86400" } });
}

export async function GET(req: Request) {
  const limit = rateLimit({ key: getClientIp(req), scope: "public-events", max: 60, windowMs: 60_000 });
  if (!limit.ok) return json({ error: "Too many requests" }, 429, { "Retry-After": String(limit.retryAfter) });

  const sp = new URL(req.url).searchParams;
  const programSlug = sp.get("program")?.trim().toLowerCase() ?? "";
  if (!/^[a-z0-9-]{1,64}$/.test(programSlug)) return json({ error: "program is required" }, 400);

  const svc = createServiceClient();
  const { data: program } = await svc.from("programs").select("id, org").eq("slug", programSlug).maybeSingle<{ id: string; org: string | null }>();
  // A brand host only serves its own brand's programs; the apex serves any.
  if (!program || !programInBrand(program.org, brandForHeaders(await headers()))) return json({ error: "Unknown program" }, 404);

  const filters = parseEventsQuery(sp);
  const origin = await getLinkOrigin();
  const { rows, taken, hasMore } = await queryEvents(svc, program.id, filters);

  return json(
    {
      events: rows.map((e) => toPublicEvent(e, taken.get(e.id) ?? 0, origin)),
      limit: filters.limit,
      offset: filters.offset,
      has_more: hasMore,
    },
    200,
    { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" },
  );
}
