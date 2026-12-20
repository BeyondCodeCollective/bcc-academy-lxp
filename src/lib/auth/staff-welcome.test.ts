import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { safeNextPath } from "./next-path";
import { BCC_CONTACT_URL, STAFF_WELCOME_COPY, continueLabel, staffWelcomePath } from "./staff-welcome";

describe("staff welcome copy", () => {
  it("never points at the retired bccacademy.io domain, and has no dashes as punctuation", () => {
    const page = readFileSync("src/app/welcome/page.tsx", "utf8");
    const text = [...Object.values(STAFF_WELCOME_COPY), BCC_CONTACT_URL, page, readFileSync("src/lib/auth/staff-welcome.ts", "utf8")].join("\n");
    expect(text).not.toMatch(/bccacademy\.io/i);
    expect(Object.values(STAFF_WELCOME_COPY).join(" ")).not.toMatch(/[–—]/);
  });
});

describe("staff welcome destination", () => {
  it("carries next=/library from sign-up through the callback redirect to the button", () => {
    const welcome = staffWelcomePath("bcc", safeNextPath("/library"));
    expect(welcome).toBe("/welcome?next=%2Flibrary");
    const next = safeNextPath(new URL(welcome, "https://learn.wearebcc.org").searchParams.get("next"));
    expect(next).toBe("/library");
    expect(continueLabel(next ?? "/dashboard")).toBe("Continue to the Library");
  });

  it("on BCC, sign-up with no next or next=/library lands on the dashboard, not the retired index", () => {
    for (const raw of [null, "/library"]) {
      const next = safeNextPath(raw, "bcc");
      expect(next).toBeNull();
      expect(staffWelcomePath("bcc", next)).toBe("/welcome");
    }
  });

  it("defaults to the dashboard and keeps the BGC host on its own page", () => {
    expect(staffWelcomePath("bcc", null)).toBe("/welcome");
    expect(continueLabel("/dashboard")).toBe("Continue to your dashboard");
    expect(staffWelcomePath("bgc", "/dashboard")).toBe("/dashboard/staff-welcome?next=%2Fdashboard");
  });
});
