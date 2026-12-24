import { describe, expect, it } from "vitest";
import { emailPattern, sameEmail } from "./email-match";

describe("email matching", () => {
  it("escapes the SQL wildcards", () => {
    expect(emailPattern("a_b%c\\d@x.test")).toBe("a\\_b\\%c\\\\d@x.test");
  });

  it("keeps only the exact address, ignoring case", () => {
    const rows = [{ email: "john@x.test" }, { email: "J*@X.test" }, { email: null }];
    expect(sameEmail(rows, "j*@x.test")).toEqual([{ email: "J*@X.test" }]);
  });
});
