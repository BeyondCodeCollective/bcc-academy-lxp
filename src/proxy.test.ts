import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// Drives the real proxy() with Supabase stubbed at the createServerClient
// boundary: getClaims decides who is signed in, the students lookup decides
// the role, and `rows` feeds the enrollment / teaching / course-date lookups.
// Everything else (host rules, redirects, cookies) is the real code.
const getClaims = vi.fn();
const maybeSingle = vi.fn();
let rows: Record<string, unknown[]> = {};
const result = (table: string) => Promise.resolve({ data: rows[table] ?? [] });
const from = vi.fn((table: string) => ({
  select: () => ({
    eq: () => ({ maybeSingle, then: (r: (v: unknown) => unknown) => result(table).then(r) }),
    in: () => result(table),
  }),
}));

let cookieOpts: { setAll: (c: { name: string; value: string; options?: object }[]) => void } | null = null;
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_u: string, _k: string, o: { cookies: NonNullable<typeof cookieOpts> }) => {
    cookieOpts = o.cookies;
    return { auth: { getClaims }, from };
  },
}));

import { proxy } from "@/proxy";

function req(url: string, cookies: Record<string, string> = {}) {
  const u = new URL(url);
  const headers = new Headers({ host: u.host });
  const cookie = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ");
  if (cookie) headers.set("cookie", cookie);
  return new NextRequest(u, { headers });
}

const signedIn = (role: string) => {
  getClaims.mockResolvedValue({ data: { claims: { sub: "user-1" } } });
  maybeSingle.mockResolvedValue({ data: { role } });
  rows = {};
};
const signedOut = () => getClaims.mockResolvedValue({ data: null });

const location = (res: Response) => {
  const l = res.headers.get("location");
  return l ? new URL(l) : null;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  signedOut();
});

describe("proxy: BGC learn host redirect", () => {
  const URL_ = "https://community.wearebgc.org/events";
  it("307s every path on learn.wearebgc.org when the env is set", async () => {
    vi.stubEnv("BGC_LEARN_REDIRECT_URL", URL_);
    for (const path of ["/", "/dashboard", "/events/x/register"]) {
      const res = await proxy(req(`https://learn.wearebgc.org${path}`));
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe(URL_);
    }
  });
  it("does not redirect other hosts or an extra preview host", async () => {
    vi.stubEnv("BGC_LEARN_REDIRECT_URL", URL_);
    vi.stubEnv("BGC_EXTRA_HOSTS", "bgc-test.vercel.app");
    for (const h of ["learn.wearebcc.org", "bccacademy.io", "bgc-test.vercel.app"]) {
      const res = await proxy(req(`https://${h}/`));
      expect(res.headers.get("location")).not.toBe(URL_);
    }
  });
  it("does nothing when the env is unset", async () => {
    vi.stubEnv("BGC_LEARN_REDIRECT_URL", "");
    const res = await proxy(req("https://learn.wearebgc.org/"));
    expect(res.headers.get("location")).not.toBe(URL_);
  });
});

describe("proxy: legacy subdomains", () => {
  it("308s a program subdomain to the apex, keeping path and query", async () => {
    const res = await proxy(req("https://catalyst.bccacademy.io/bcc/mass?utm=x"));
    expect(res.status).toBe(308);
    const to = location(res)!;
    expect(to.host).toBe("bccacademy.io");
    expect(to.pathname + to.search).toBe("/bcc/mass?utm=x");
    expect(to.protocol).toBe("https:");
  });

  it("leaves the apex, www and preview hosts alone", async () => {
    for (const u of [
      "https://bccacademy.io/bcc/mass",
      "https://www.bccacademy.io/bcc/mass",
      "https://learning-portal-git-x-beyond-code-collective.vercel.app/bcc/mass",
    ]) {
      const res = await proxy(req(u));
      expect(res.status).toBe(200);
      expect(location(res)).toBeNull();
    }
  });
});

describe("proxy: routes that skip the auth check", () => {
  it("never asks Supabase on a public page, and still sets the program cookie", async () => {
    const res = await proxy(req("https://bccacademy.io/bcc/mass"));
    expect(getClaims).not.toHaveBeenCalled();
    expect(res.cookies.get("program-slug")?.value).toBeTruthy();
  });

  it("refreshes the session on /library so an expired token does not read as signed out", async () => {
    for (const path of ["/library/ai-engineering-claude", "/library/ai-engineering-claude/abc"]) {
      getClaims.mockClear();
      const res = await proxy(req(`https://learn.wearebcc.org${path}`));
      expect(getClaims).toHaveBeenCalledTimes(1);
      expect(location(res)).toBeNull();
    }
  });

  it("forwards a refreshed session cookie to the page, not the stale one", async () => {
    // An expired access token is refreshed inside getClaims, which calls setAll. The page renders
    // in the same request and must read the NEW cookie: the refresh token was just rotated, so
    // the old one cannot be refreshed a second time and the admin would read as signed out.
    getClaims.mockImplementation(async () => {
      cookieOpts!.setAll([{ name: "sb-auth-token", value: "NEW" }]);
      return { data: { claims: { sub: "user-1" } } };
    });
    const res = await proxy(req("https://learn.wearebcc.org/library/ai-engineering-claude", { "sb-auth-token": "OLD", other: "1" }));
    const forwarded = res.headers.get("x-middleware-request-cookie") ?? "";
    expect(forwarded).toContain("sb-auth-token=NEW");
    expect(forwarded).not.toContain("OLD");
    expect(forwarded).toContain("other=1");
  });

  it("forwards the program slug and pathname to server components", async () => {
    const res = await proxy(req("https://bccacademy.io/bcc/mass"));
    expect(res.headers.get("x-middleware-request-x-pathname")).toBe("/bcc/mass");
    expect(res.headers.get("x-middleware-request-x-program-slug")).toBeTruthy();
  });

  it("skips auth entirely when Supabase isn't configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const res = await proxy(req("https://bccacademy.io/dashboard"));
    expect(getClaims).not.toHaveBeenCalled();
    expect(location(res)).toBeNull();
  });
});

describe("proxy: signed-out visitors", () => {
  it("sends /dashboard/* to /login carrying the destination", async () => {
    const res = await proxy(req("https://bccacademy.io/dashboard/track/mass/1"));
    const to = location(res)!;
    expect(to.pathname).toBe("/login");
    expect(to.searchParams.get("next")).toBe("/dashboard/track/mass/1");
  });

  it("lets them see the public homepage", async () => {
    const res = await proxy(req("https://bccacademy.io/"));
    expect(location(res)).toBeNull();
  });
});

describe("proxy: learn.wearebcc.org root", () => {
  it("serves a signed-out / the public Learn page by rewrite, URL unchanged", async () => {
    const res = await proxy(req("https://learn.wearebcc.org/"));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-rewrite")).toBe("https://learn.wearebcc.org/learn");
  });
  it("308s /events, with or without a query, to the Learn page's Live section", async () => {
    for (const url of ["https://learn.wearebcc.org/events", "https://learn.wearebcc.org/events?format=virtual&q=x"]) {
      const res = await proxy(req(url));
      expect(res.status).toBe(308);
      expect(res.headers.get("location")).toBe("https://learn.wearebcc.org/#live");
    }
  });
  it("308s /events for a signed-in visitor too", async () => {
    signedIn("student");
    const res = await proxy(req("https://learn.wearebcc.org/events"));
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://learn.wearebcc.org/#live");
  });
  it("leaves /events on bccacademy.io and learn.wearebgc.org alone", async () => {
    for (const url of ["https://bccacademy.io/events", "https://learn.wearebgc.org/events"]) {
      expect(location(await proxy(req(url)))).toBeNull();
    }
  });
  it("sends the signed-out BCC Library index to Learn On-demand, and only there", async () => {
    for (const url of ["https://learn.wearebcc.org/library", "https://learn.wearebcc.org/library/"]) {
      const res = await proxy(req(url));
      expect(res.status).toBe(308);
      expect(res.headers.get("location")).toBe("https://learn.wearebcc.org/#on-demand");
    }
    expect(location(await proxy(req("https://learn.wearebgc.org/library")))).toBeNull();
  });
  it("sends the signed-in BCC Library index to the learner home", async () => {
    signedIn("student");
    const res = await proxy(req("https://learn.wearebcc.org/library"));
    expect(res.status).toBe(307);
    expect(location(res)!.pathname).toBe("/dashboard");
    expect(location(res)!.host).toBe("learn.wearebcc.org");
  });
  it("leaves event pages, series pages, sign-in and sign-up alone", async () => {
    for (const path of ["/events/spring-mixer", "/events/spring-mixer/register", "/library/ai-engineering-claude", "/login", "/signup"]) {
      const res = await proxy(req(`https://learn.wearebcc.org${path}`));
      expect(location(res)).toBeNull();
    }
  });
  it("lands a signed-in visitor on their home, never on wearebcc.org", async () => {
    signedIn("student");
    const root = await proxy(req("https://learn.wearebcc.org/"));
    expect(location(root)!.host).toBe("learn.wearebcc.org");
    expect(location(root)!.pathname).toBe("/dashboard");
    // After login the callback sends people to ?next= or /dashboard, not "/".
    const login = await proxy(req("https://learn.wearebcc.org/login"));
    expect(location(login)!.host).toBe("learn.wearebcc.org");
    expect(location(login)!.pathname).toBe("/dashboard");
  });
  it("does not change bccacademy.io or learn.wearebgc.org", async () => {
    const apex = await proxy(req("https://bccacademy.io/"));
    expect(location(apex)).toBeNull();
    const bgc = await proxy(req("https://learn.wearebgc.org/"));
    expect(location(bgc)?.host).not.toBe("www.wearebcc.org");
  });
});

describe("proxy: signed-in visitors", () => {
  it("never shows /login or /signup: goes to a safe ?next=, else the dashboard", async () => {
    signedIn("student");
    for (const path of ["/login", "/signup"]) {
      const withNext = await proxy(req(`https://learn.wearebcc.org${path}?next=/events/spring-mixer`));
      expect(location(withNext)!.pathname).toBe("/events/spring-mixer");
      const bad = await proxy(req(`https://learn.wearebcc.org${path}?next=//evil.example`));
      expect(location(bad)!.pathname).toBe("/dashboard");
      const bare = await proxy(req(`https://learn.wearebcc.org${path}`));
      expect(location(bare)!.pathname).toBe("/dashboard");
    }
  });

  it("sends a signed-in visitor on /signup (no next, or next=/library) to the learner home, not /library", async () => {
    signedIn("student");
    for (const q of ["", "?next=/library", "?next=/library/"]) {
      const res = await proxy(req(`https://learn.wearebcc.org/signup${q}`));
      expect(location(res)!.pathname).toBe("/dashboard");
    }
    const series = await proxy(req("https://learn.wearebcc.org/signup?next=/library/ai-engineering-claude"));
    expect(location(series)!.pathname).toBe("/library/ai-engineering-claude");
  });
  it("still shows /login to a signed-out visitor and to a failed link exchange", async () => {
    const out = await proxy(req("https://learn.wearebcc.org/login?next=/library"));
    expect(location(out)).toBeNull();
    signedIn("student");
    const failed = await proxy(req("https://learn.wearebcc.org/login?error=expired"));
    expect(location(failed)).toBeNull();
  });

  it("sends a student on / to /dashboard", async () => {
    signedIn("student");
    const res = await proxy(req("https://bccacademy.io/"));
    expect(location(res)!.pathname).toBe("/dashboard");
  });

  it("sends staff on / and /dashboard straight to the admin panel", async () => {
    signedIn("admin");
    for (const u of ["https://bccacademy.io/", "https://bccacademy.io/dashboard"]) {
      const res = await proxy(req(u));
      expect(location(res)!.pathname).toBe("/dashboard/admin");
    }
  });

  it("lets an admin who takes a running course through to the dashboard page", async () => {
    signedIn("admin");
    rows = {
      student_tracks: [{ track_slug: "field-ready-staff-cohort" }],
      track_overrides: [{ start_date: "2099-01-05", total_weeks: 6 }],
    };
    const res = await proxy(req("https://bccacademy.io/dashboard"));
    expect(location(res)?.pathname).not.toBe("/dashboard/admin");
  });

  it("sends an admin whose course has ended straight to the admin panel", async () => {
    signedIn("admin");
    rows = {
      student_tracks: [{ track_slug: "old-course" }],
      track_overrides: [{ start_date: "2020-01-06", total_weeks: 6 }],
    };
    const res = await proxy(req("https://bccacademy.io/dashboard"));
    expect(location(res)!.pathname).toBe("/dashboard/admin");
  });

  it("sends an admin who teaches their enrolled course to the admin panel", async () => {
    signedIn("admin");
    rows = {
      student_tracks: [{ track_slug: "field-ready-staff-cohort" }],
      instructor_tracks: [{ track_slug: "field-ready-staff-cohort" }],
      track_overrides: [{ start_date: "2099-01-05", total_weeks: 6 }],
    };
    const res = await proxy(req("https://bccacademy.io/dashboard"));
    expect(location(res)!.pathname).toBe("/dashboard/admin");
  });

  it("lets an admin finishing sign-up through so setup runs", async () => {
    signedIn("admin");
    const res = await proxy(req("https://bccacademy.io/dashboard?setup=1"));
    expect(location(res)?.pathname).not.toBe("/dashboard/admin");
  });

  it("keeps a student on /dashboard", async () => {
    signedIn("student");
    const res = await proxy(req("https://bccacademy.io/dashboard"));
    expect(location(res)).toBeNull();
  });

  it("does not bounce staff who are previewing as a student", async () => {
    signedIn("super_admin");
    const res = await proxy(
      req("https://bccacademy.io/dashboard", { "preview-as-student": "1" }),
    );
    expect(location(res)).toBeNull();
  });

  it("does not bounce staff who are using the ?as= preview override", async () => {
    signedIn("admin");
    const res = await proxy(req("https://bccacademy.io/dashboard?as=catalyst"));
    expect(location(res)).toBeNull();
    expect(res.cookies.get("program-override")?.value).toBe("catalyst");
  });

  it("skips the role lookup on deeper dashboard routes", async () => {
    signedIn("admin");
    const res = await proxy(req("https://bccacademy.io/dashboard/track/mass/1"));
    expect(from).not.toHaveBeenCalled();
    expect(location(res)).toBeNull();
  });

  it("adds a report-only strict CSP with a per-request nonce and leaves enforcement alone", async () => {
    signedOut();
    const a = await proxy(req("https://bccacademy.io/about"));
    const b = await proxy(req("https://bccacademy.io/about"));
    const ro = a.headers.get("content-security-policy-report-only") ?? "";
    expect(ro).toMatch(/script-src [^;]*'nonce-[^']+'[^;]*'strict-dynamic'/);
    expect(ro).not.toContain("'unsafe-inline'");
    expect(ro).not.toContain("'unsafe-eval'");
    expect(ro).toContain("report-uri /api/csp-report?ro=1");
    expect(a.headers.get("content-security-policy")).toBeNull();
    expect(ro).not.toBe(b.headers.get("content-security-policy-report-only"));
  });
});
