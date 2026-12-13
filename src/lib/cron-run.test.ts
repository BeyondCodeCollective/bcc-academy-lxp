import { beforeEach, describe, expect, it, vi } from "vitest";

const rows: Record<string, unknown>[] = [];
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: () => ({
      insert: (r: Record<string, unknown>) => ({
        select: () => ({ single: async () => (rows.push({ ...r, id: "run-1" }), { data: { id: "run-1" }, error: null }) }),
      }),
      update: (patch: Record<string, unknown>) => ({
        eq: async () => (Object.assign(rows[0], patch), { error: null }),
      }),
    }),
  }),
}));

import { cronRoute } from "./cron-run";

const req = (auth?: string) => new Request("https://x/api/cron/t", { headers: auth ? { authorization: auth } : {} });

beforeEach(() => {
  rows.length = 0;
  vi.unstubAllEnvs();
});

describe("cronRoute", () => {
  it("rejects a bad bearer without recording a run", async () => {
    vi.stubEnv("CRON_SECRET", "s");
    const h = vi.fn();
    expect((await cronRoute("t", h)(req("Bearer no"))).status).toBe(401);
    expect(h).not.toHaveBeenCalled();
    expect(rows).toHaveLength(0);
  });
  it("records an ok run", async () => {
    vi.stubEnv("CRON_SECRET", "s");
    const res = await cronRoute("t", async () => Response.json({ ok: true }))(req("Bearer s"));
    expect(res.status).toBe(200);
    expect(rows[0]).toMatchObject({ name: "t", ok: true, message: null });
    expect(rows[0].finished_at).toBeTruthy();
  });
  it("records ok:false bodies and HTTP errors as failures", async () => {
    await cronRoute("t", async () => Response.json({ ok: false, error: "boom" }, { status: 500 }))(req());
    expect(rows[0]).toMatchObject({ ok: false, message: "boom" });
  });
  it("records a thrown error and rethrows it", async () => {
    await expect(cronRoute("t", async () => { throw new Error("kaput"); })(req())).rejects.toThrow("kaput");
    expect(rows[0]).toMatchObject({ ok: false, message: "kaput" });
  });
});
