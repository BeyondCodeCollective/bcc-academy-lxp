import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

const PROGRAMS = [
  { id: "p-forte", slug: "forte", name: "Forte Bahamas", org: "bcc" },
  { id: "p-fr", slug: "field-ready", name: "Field Ready", org: "bcc" },
  { id: "p-cat", slug: "catalyst", name: "Catalyst", org: "bcc" },
];
const state = { baseSlug: "forte", role: "admin", home: "p-forte", grants: [{ programId: "p-forte", role: "admin", trackSlug: null }] as unknown[] };
const seen: { programIds: string[] }[] = [];

vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "learn.wearebcc.org" }) }));
vi.mock("ai", () => ({ generateText: async () => ({ text: "ok", usage: {} }), stepCountIs: () => ({}) }));
vi.mock("@/lib/ai/model", () => ({ aiModel: () => ({}), aiModelName: () => "m", aiProviderOptions: () => ({}) }));
vi.mock("@/lib/auth/session", () => ({ getSessionContext: async () => ({ userId: "u1", student: { role: state.role } }) }));
vi.mock("@/lib/auth/preview-mode", () => ({ isPreviewingAsStudent: async () => false }));
vi.mock("@/lib/programs/brand", () => ({ brandForHeaders: () => "bcc" }));
vi.mock("@/lib/programs/server", () => ({ resolveBaseProgram: async () => ({ slug: state.baseSlug }) }));
vi.mock("@/lib/programs/scope", () => ({ resolveScopeTrackSlugs: async () => [] }));
vi.mock("@/app/dashboard/admin/actions-shared", () => ({ logAdminAccess: async () => {} }));
vi.mock("@/lib/admin-assistant/actions/actor", () => ({
  resolveWebActor: async () => ({ userId: "u1", email: "a@wearebcc.org", role: state.role, programId: state.home, isMaster: false, grants: state.grants }),
}));
vi.mock("@/lib/admin-assistant/tools", () => ({
  buildAssistantTools: (ac: { programIds: string[] }) => {
    seen.push({ programIds: ac.programIds });
    return {};
  },
}));
vi.mock("@/lib/supabase/server", () => {
  const q = (rows: unknown[]) => {
    const o: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gte", "in"]) o[m] = () => o;
    o.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, count: 0, error: null }).then(ok);
    o.insert = async () => ({ error: null });
    return o;
  };
  return { createServiceClient: () => ({ from: (t: string) => q(t === "programs" ? PROGRAMS : []) }) };
});

import { POST } from "./route";

const ask = () => POST(new Request("http://x/api/admin/ask", { method: "POST", body: JSON.stringify({ question: "How many enrolled?" }) }));

describe("POST /api/admin/ask for a Forte admin", () => {
  beforeEach(() => {
    seen.length = 0;
    Object.assign(state, { baseSlug: "forte", role: "admin", home: "p-forte", grants: [{ programId: "p-forte", role: "admin", trackSlug: null }] });
  });

  it("answers with Forte as the only scope", async () => {
    const res = await ask();
    expect(res.status).toBe(200);
    expect(seen[0].programIds).toEqual(["p-forte"]);
  });

  it("is refused when the resolved program is Field Ready", async () => {
    state.baseSlug = "field-ready";
    expect((await ask()).status).toBe(403);
  });

  it("is refused on the Catalyst hub", async () => {
    state.baseSlug = "marketing";
    expect((await ask()).status).toBe(403);
  });

  it("leaves super admins unconfined", async () => {
    Object.assign(state, { role: "super_admin", home: null, grants: [], baseSlug: "field-ready" });
    const res = await ask();
    expect(res.status).toBe(200);
    expect(seen[0].programIds).toEqual(["p-forte", "p-fr", "p-cat"]); // whole brand, as before
  });
});
