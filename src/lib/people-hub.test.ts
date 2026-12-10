import { describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  allow: [] as Record<string, unknown>[],
  invites: [] as Record<string, unknown>[],
  accounts: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from(table: string) {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.in = () => q;
      q.then = (ok: (v: unknown) => unknown) =>
        Promise.resolve({
          data:
            table === "allowed_signup_emails"
              ? db.allow
              : table === "invites"
                ? db.invites
                : db.accounts.map((email) => ({ email })),
        }).then(ok);
      return q;
    },
  }),
}));

import { searchPendingPeople } from "./people-hub";

const allow = (email: string, track: string, first = "", last = "") => ({ email, track_slug: track, first_name: first, last_name: last });

describe("searchPendingPeople", () => {
  it("matches name and email, drops people who already have an account, and counts", async () => {
    db.allow = [allow("Ann@x.org", "a", "Ann", "Lee"), allow("bo@x.org", "a"), allow("cy@x.org", "b")];
    db.invites = [{ email: "ann@x.org", track_slug: "a", status: "sent" }];
    db.accounts = ["cy@x.org"];

    const all = await searchPendingPeople(["a", "b"], { q: "", track: "all", role: "all" });
    expect(all.total).toBe(2);
    expect(all.invited).toBe(1);
    expect(all.allowlisted).toBe(1);

    const byName = await searchPendingPeople(["a", "b"], { q: "lee", track: "all", role: "all" });
    expect(byName.people.map((p) => p.email)).toEqual(["ann@x.org"]);
    const byEmail = await searchPendingPeople(["a", "b"], { q: "bo@", track: "all", role: "all" });
    expect(byEmail.people.map((p) => p.email)).toEqual(["bo@x.org"]);
  });

  it("applies the course filter and hides pending rows for staff role filters", async () => {
    db.allow = [allow("a@x.org", "a"), allow("b@x.org", "b")];
    db.invites = [];
    db.accounts = [];
    const onB = await searchPendingPeople(["a", "b"], { q: "", track: "b", role: "all" });
    expect(onB.people.map((p) => p.email)).toEqual(["b@x.org"]);
    const staffOnly = await searchPendingPeople(["a", "b"], { q: "", track: "all", role: "instructor" });
    expect(staffOnly).toEqual({ people: [], total: 0, invited: 0, allowlisted: 0 });
  });

  it("caps the page but still reports the full total", async () => {
    db.allow = Array.from({ length: 7 }, (_, i) => allow(`p${i}@x.org`, "a"));
    db.invites = [];
    db.accounts = [];
    const r = await searchPendingPeople(["a"], { q: "", track: "all", role: "all" }, 3);
    expect(r.people).toHaveLength(3);
    expect(r.total).toBe(7);
  });
});
