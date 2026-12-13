import { createServiceClient } from "@/lib/supabase/server";

// Records every cron run (name, start, finish, ok, message) in `cron_runs` so
// failures are visible. Call it AFTER the bearer check so rejected requests are
// not logged. Recording is best effort: a missing table or a database error
// must never change what the cron itself does or returns.

const MAX_MESSAGE = 500;

async function note(label: string, work: () => PromiseLike<{ error: { message: string } | null }>) {
  try {
    const { error } = await work();
    if (error) console.error(`[cron-run] ${label}`, error.message);
  } catch (err) {
    console.error(`[cron-run] ${label}`, err);
  }
}

async function outcome(res: Response): Promise<{ ok: boolean; message: string | null }> {
  let message: string | null = null;
  let ok = res.status < 400;
  try {
    const body = (await res.clone().json()) as Record<string, unknown>;
    if (body && typeof body === "object") {
      if (body.ok === false) ok = false;
      const detail = body.error ?? body.skipped;
      if (typeof detail === "string") message = detail;
    }
  } catch {
    // Non-JSON body: the status code alone decides.
  }
  if (!ok && !message) message = `HTTP ${res.status}`;
  return { ok, message: message ? message.slice(0, MAX_MESSAGE) : null };
}

export async function recordCronRun(name: string, run: () => Promise<Response>): Promise<Response> {
  let svc: ReturnType<typeof createServiceClient> | null = null;
  let id: string | null = null;
  try {
    svc = createServiceClient();
    const { data, error } = await svc.from("cron_runs").insert({ name }).select("id").single();
    if (error) console.error("[cron-run] start", error.message);
    else id = (data as { id: string }).id;
  } catch (err) {
    console.error("[cron-run] start", err);
  }
  const finish = async (ok: boolean, message: string | null) => {
    if (!svc || !id) return;
    const client = svc;
    await note("finish", () => client.from("cron_runs").update({ finished_at: new Date().toISOString(), ok, message }).eq("id", id as string));
  };

  let res: Response;
  try {
    res = await run();
  } catch (err) {
    await finish(false, (err instanceof Error ? err.message : String(err)).slice(0, MAX_MESSAGE));
    throw err;
  }
  const o = await outcome(res);
  await finish(o.ok, o.message);
  return res;
}

/** Route wrapper for every cron: bearer check (no CRON_SECRET means accept all,
 *  for preview and local), then the run is recorded. */
export function cronRoute(name: string, handler: (request: Request) => Promise<Response>) {
  return async function GET(request: Request): Promise<Response> {
    const secret = process.env.CRON_SECRET;
    if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
      return new Response("Unauthorized", { status: 401 });
    }
    return recordCronRun(name, () => handler(request));
  };
}
