import { describe, expect, it } from "vitest";
import { studentJoin } from "./student-join";

describe("studentJoin", () => {
  it("omits zip and date of birth for non-intake surveys", () => {
    expect(studentJoin("pre-survey-spring-2026")).toBe("students(first_name, last_name, email)");
    expect(studentJoin(["a", "b"], ", is_test")).toBe("students(first_name, last_name, email, is_test)");
  });
  it("includes them when the intake is queried", () => {
    expect(studentJoin("bcc-learner-intake")).toContain("zip, date_of_birth");
    expect(studentJoin(["a", "bcc-learner-intake"], ", is_test")).toBe(
      "students(first_name, last_name, email, zip, date_of_birth, is_test)",
    );
  });
});
