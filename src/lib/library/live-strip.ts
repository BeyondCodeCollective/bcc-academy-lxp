import { registerUrlForBrand } from "@/lib/programs/brand";
import { createServiceClient } from "@/lib/supabase/server";
import { parseEventsQuery, queryEvents, toPublicEvent, type PublicEvent } from "@/lib/events-directory";

// The next BCC sessions for the Live strip on /library. Same rows as the public events feed, read
// directly. Any failure returns [] so the library never breaks over the strip.
export async function nextBccSessions(limit = 2): Promise<PublicEvent[]> {
  try {
    const svc = createServiceClient();
    const { data } = await svc.from("programs").select("id, slug").eq("org", "bcc");
    const programs = (data ?? []) as { id: string; slug: string }[];
    if (programs.length === 0) return [];
    const slugById = new Map(programs.map((p) => [p.id, p.slug]));
    const filters = parseEventsQuery(new URLSearchParams({ when: "upcoming", limit: String(limit) }));
    const { rows, taken } = await queryEvents(svc, programs.map((p) => p.id), filters);
    return rows.map((e) => toPublicEvent(e, taken.get(e.id) ?? 0, slugById.get(e.program_id) ?? "", registerUrlForBrand("bcc", e.slug)));
  } catch {
    return [];
  }
}
