import { describe, expect, it } from "vitest";
import { makeSupabase } from "@/test-utils/supabase-mock";
import { seedNameForEmail } from "./seed-name";

const applications = [{ email: "john@example.test", full_name: "John Doe", responses: {}, created_at: "2026-01-01" }];
const admin = () =>
  makeSupabase((table) => ({ data: table === "public_survey_responses" ? applications : null })) as unknown as Parameters<
    typeof seedNameForEmail
  >[0];

describe("seedNameForEmail application match", () => {
  it.each(["j_hn@example.test", "j%@example.test", "j*@example.test"])(
    "never names %s after another applicant",
    async (email) => {
      expect(await seedNameForEmail(admin(), email)).toEqual({ first_name: "", last_name: "" });
    },
  );

  it("takes the name from the address's own application", async () => {
    expect(await seedNameForEmail(admin(), "John@Example.test")).toEqual({ first_name: "John", last_name: "Doe" });
  });
});
