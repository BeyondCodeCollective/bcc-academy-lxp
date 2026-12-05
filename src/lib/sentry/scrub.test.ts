import { describe, expect, it } from "vitest";
import type { ErrorEvent } from "@sentry/nextjs";
import { redactText, scrubBreadcrumb, scrubEvent } from "./scrub";

describe("scrubEvent", () => {
  it("drops user, request body, cookies, headers and query strings", () => {
    const event = {
      type: undefined,
      user: { id: "u1", email: "kid@school.org", username: "Kim" },
      server_name: "host",
      extra: { name: "Kim" },
      request: {
        method: "POST",
        url: "https://bccacademy.io/dashboard?email=kid@school.org",
        data: { name: "Kim", email: "kid@school.org" },
        cookies: { "sb-access-token": "secret" },
        headers: { authorization: "Bearer x", cookie: "a=b" },
        query_string: "email=kid@school.org",
      },
      message: "failed for kid@school.org",
      exception: { values: [{ value: "bad row for a.b+c@x.co.uk" }] },
      breadcrumbs: [
        { category: "console", message: "Kim typed hello" },
        { category: "ui.click", message: "button.Kim" },
        { category: "fetch", data: { url: "/api/x?e=a@b.co", method: "GET", status_code: 500, body: "Kim" } },
        { category: "navigation", data: { from: "/a?x=1", to: "/b?y=2" } },
      ],
    } as unknown as ErrorEvent;

    const out = scrubEvent(event);
    expect(out.user).toBeUndefined();
    expect(out.extra).toBeUndefined();
    expect(out.server_name).toBeUndefined();
    expect(out.request).toEqual({ method: "POST", url: "https://bccacademy.io/dashboard" });
    expect(out.message).toBe("failed for [email]");
    expect(out.exception?.values?.[0].value).toBe("bad row for [email]");
    expect(out.breadcrumbs).toHaveLength(2);
    expect(out.breadcrumbs?.[0].data).toEqual({ method: "GET", status_code: 500, url: "/api/x" });
    expect(out.breadcrumbs?.[1].data).toEqual({ from: "/a", to: "/b" });
    expect(JSON.stringify(out)).not.toMatch(/Kim|kid@|secret|Bearer/);
  });
});

describe("redactText / scrubBreadcrumb", () => {
  it("redacts multiple emails", () => {
    expect(redactText("a@b.co and c@d.org")).toBe("[email] and [email]");
  });
  it("drops console and click breadcrumbs", () => {
    expect(scrubBreadcrumb({ category: "console" })).toBeNull();
    expect(scrubBreadcrumb({ category: "ui.input" })).toBeNull();
  });
});
