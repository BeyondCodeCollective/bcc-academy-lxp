import { describe, expect, it } from "vitest";
import { makeSupabase } from "@/test-utils/supabase-mock";
import { findLearner } from "./resolve";

// The database hands back another address's row, as a wildcard pattern would.
const svc = () =>
  makeSupabase(() => ({
    data: [{ id: "s1", first_name: "John", last_name: "Doe", email: "john@example.test", program_id: null }],
    error: null,
  })) as unknown as Parameters<typeof findLearner>[0];

describe("findLearner by email", () => {
  it.each(["j_hn@example.test", "j%@example.test", "j*@example.test"])("never picks another learner for %s", async (q) => {
    expect((await findLearner(svc(), q)).ok).toBe(false);
  });

  it("finds the exact address whatever its case", async () => {
    expect(await findLearner(svc(), "John@Example.test")).toMatchObject({ ok: true, value: { id: "s1" } });
  });
});
