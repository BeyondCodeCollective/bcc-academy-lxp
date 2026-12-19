import type { SupabaseClient } from "@supabase/supabase-js";
import { isMasterEmail } from "@/lib/auth/admins";
import { getProgramGrants } from "@/lib/auth/program-access";
import type { WebActor } from "./types";

/** The signed-in staff member as the admin cores expect them. Built from the session's user id, never from the request body. */
export async function resolveWebActor(svc: SupabaseClient, userId: string): Promise<WebActor | null> {
  const { data } = await svc.from("students").select("id, role, program_id, email").eq("id", userId).maybeSingle();
  const s = data as { id: string; role: string | null; program_id: string | null; email: string | null } | null;
  if (!s) return null;
  const email = (s.email ?? "").toLowerCase();
  return {
    svc: svc as WebActor["svc"],
    userId: s.id,
    email,
    role: s.role ?? "",
    programId: s.program_id,
    isMaster: isMasterEmail(email),
    grants: await getProgramGrants(s.id),
  };
}
