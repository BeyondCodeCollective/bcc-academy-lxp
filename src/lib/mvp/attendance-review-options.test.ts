import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ actor: vi.fn(), from: vi.fn(), scope: vi.fn(), filters: [] as unknown[], tables: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/app/dashboard/admin/actions-shared", () => ({ requireCapability: h.actor }));
vi.mock("@/lib/programs/scope", () => ({ resolveScopeTrackSlugs: h.scope }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: vi.fn() }));
import { loadAttendanceReviewOptions } from "./attendance-review-options";
beforeEach(() => {
  vi.clearAllMocks(); h.filters = []; h.tables = [];
  h.actor.mockResolvedValue({ role: "instructor", programId: null, grants: [{ programId: "p", role: "instructor", trackSlug: "allowed" }], svc: { from: h.from } });
  h.scope.mockResolvedValue(["allowed", "other"]);
  h.from.mockImplementation((table: string) => {
    h.tables.push(table);
    let cursor = false;
    const query: Record<string, unknown> = {};
    for (const method of ["select", "in", "eq", "order", "limit", "gt"]) query[method] = (key: string, value: unknown) => {
      h.filters.push([table, method, key, value]);
      if (method === "gt") cursor = true;
      return query;
    };
    query.then = (resolve: (value: unknown) => unknown) => resolve({ error: null, data:
      table === "programs" ? [{ id: "p", slug: "program", name: "Program" }] :
      table === "student_tracks" ? cursor ? [] : [{ id: "1", student_id: "learner", track_slug: "allowed" }] :
      [{ id: "learner", first_name: "Example", last_name: "Learner" }] });
    return query;
  });
});
it("narrows programs and courses before loading learner choices", async () => {
  expect(await loadAttendanceReviewOptions()).toEqual([{ programId: "p", courseSlug: "allowed", learnerId: "learner", label: "Example Learner · allowed · Program" }]);
  expect(h.filters).toContainEqual(["programs", "in", "id", ["p"]]);
  expect(h.filters).toContainEqual(["student_tracks", "eq", "program_id", "p"]);
  expect(h.filters).toContainEqual(["student_tracks", "in", "track_slug", ["allowed"]]);
  expect(h.filters).toContainEqual(["students", "in", "id", ["learner"]]);
});
it("returns no options or learner reads without a program scope", async () => {
  h.actor.mockResolvedValue({ role: "instructor", programId: null, grants: [], svc: { from: h.from } });
  expect(await loadAttendanceReviewOptions()).toEqual([]);
  expect(h.from).not.toHaveBeenCalled();
});
it("denies a non-staff account before reading names", async () => {
  h.actor.mockResolvedValue({ role: "student", programId: "p", grants: [], svc: { from: h.from } });
  await expect(loadAttendanceReviewOptions()).rejects.toThrow("access");
  expect(h.from).not.toHaveBeenCalled();
});
