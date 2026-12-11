import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { brandForHeaders, brandFromParam, registerUrlForBrand } from "@/lib/programs/brand";
import { isOrg, type Org } from "@/lib/programs/org";
import { createServiceClient } from "@/lib/supabase/server";
import { getLinkOrigin } from "@/lib/link-origin";
import { rateLimit, getClientIp } from "@/lib/rate-limit";
import { feedCorsHeaders } from "@/lib/public-feed-cors";
import { parseEventsQuery, queryEvents, toPublicEvent, type ProgramScopeIds } from "@/lib/events-directory";

// Public, read-only events feed for the brand marketing sites (wearebcc.org,
// wearebgc.org) and program sites. Open, non-archived events only, in a fixed
// field set (see toPublicEvent): no attendee or registration data is ever
// selected into the response. Contract: docs/public-events-feed.md.

const json = (req: Request, body: unknown, status = 200, extra: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { ...feedCorsHeaders(req.headers.get("origin")), ...extra } });

export function OPTIONS(req: Request) {
  return new NextResponse(null, {
    status: 204,
    headers: { ...feedCorsHeaders(req.headers.get("origin")), "Access-Control-Max-Age": "86400" },
  });
}

type ProgramRow = { id: string; slug: string; org: string | null };

export async function GET(req: Request) {
  const limit = rateLimit({ key: getClientIp(req), scope: "public-events", max: 60, windowMs: 60_000 });
  if (!limit.ok) return json(req, { error: "Too many requests" }, 429, { "Retry-After": String(limit.retryAfter) });

  const sp = new URL(req.url).searchParams;
  const hostBrand = brandForHeaders(await headers());
  const rawBrand = sp.get("brand")?.trim() ?? "";
  const paramBrand = brandFromParam(rawBrand);
  if (rawBrand && !paramBrand) return json(req, { error: "Unknown brand" }, 400);
  // A brand host only serves its own brand; the apex may ask for either.
  if (hostBrand && paramBrand && hostBrand !== paramBrand) return json(req, { error: "Unknown brand" }, 404);
  const brand: Org | null = hostBrand ?? paramBrand;

  const programSlug = sp.get("program")?.trim().toLowerCase() ?? "";
  if (programSlug && !/^[a-z0-9-]{1,64}$/.test(programSlug)) return json(req, { error: "Unknown program" }, 400);
  if (!brand && !programSlug) return json(req, { error: "brand or program is required" }, 400);

  const svc = createServiceClient();
  let scope: ProgramScopeIds;
  const slugById = new Map<string, ProgramRow>();

  if (programSlug) {
    const { data } = await svc.from("programs").select("id, slug, org").eq("slug", programSlug).maybeSingle<ProgramRow>();
    if (!data || (brand && data.org !== brand)) return json(req, { error: "Unknown program" }, 404);
    scope = data.id;
    slugById.set(data.id, data);
  } else {
    const { data } = await svc.from("programs").select("id, slug, org").eq("org", brand as Org);
    const programs = (data ?? []) as ProgramRow[];
    for (const p of programs) slugById.set(p.id, p);
    scope = programs.map((p) => p.id); // empty set matches nothing
  }

  const filters = parseEventsQuery(sp);
  const { rows, taken, hasMore } = await queryEvents(svc, scope, filters);
  const fallbackOrigin = await getLinkOrigin();

  const events = rows.map((e) => {
    const program = slugById.get(e.program_id);
    const org = program?.org;
    // An untagged program has no brand host to point at, so it keeps this request's origin.
    const registerUrl = isOrg(org) ? registerUrlForBrand(org, e.slug) : `${fallbackOrigin}/events/${e.slug}/register`;
    return toPublicEvent(e, taken.get(e.id) ?? 0, program?.slug ?? "", registerUrl);
  });

  return json(
    req,
    { events, limit: filters.limit, offset: filters.offset, has_more: hasMore },
    200,
    { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
  );
}
