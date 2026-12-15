import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { consentAllowsSync, hasSyncConsent, type ConsentRow } from "./consent";

const adult: ConsentRow = { marketing_status: "opted_in", is_minor: false, is_test: false, guardian_consent: false };

describe("consentAllowsSync", () => {
  it("syncs an opted-in adult", () => {
    expect(consentAllowsSync(adult)).toBe(true);
  });

  it("never syncs without an opt-in, whatever else is true", () => {
    for (const marketing_status of ["unknown", "unsubscribed", "suppressed"]) {
      expect(consentAllowsSync({ ...adult, marketing_status })).toBe(false);
    }
    expect(consentAllowsSync(null)).toBe(false);
    expect(consentAllowsSync(undefined)).toBe(false);
  });

  it("never syncs an under-18 contact without guardian consent", () => {
    expect(consentAllowsSync({ ...adult, is_minor: true })).toBe(false);
    expect(consentAllowsSync({ ...adult, is_minor: true, guardian_consent: false })).toBe(false);
  });

  it("syncs an under-18 contact only with guardian consent recorded", () => {
    expect(consentAllowsSync({ ...adult, is_minor: true, guardian_consent: true })).toBe(true);
  });

  it("never syncs test or deleted contacts", () => {
    expect(consentAllowsSync({ ...adult, is_test: true })).toBe(false);
    expect(consentAllowsSync({ ...adult, deleted_at: "2026-12-01T00:00:00Z" })).toBe(false);
  });
});

function svcWith(contact: ConsentRow | null, opts: { error?: boolean; throws?: boolean } = {}) {
  return {
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      q.maybeSingle = async () => {
        if (opts.throws) throw new Error("boom");
        if (table === "programs") return { data: { org: "bcc" } };
        return opts.error ? { data: null, error: { message: "relation does not exist" } } : { data: contact, error: null };
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

describe("hasSyncConsent", () => {
  it("allows a consented contact", async () => {
    expect(await hasSyncConsent(svcWith(adult), "catalyst", "A@x.org")).toBe(true);
  });
  it("denies an unknown contact (no contacts row)", async () => {
    expect(await hasSyncConsent(svcWith(null), "catalyst", "a@x.org")).toBe(false);
  });
  it("fails closed when the table is missing or the read throws", async () => {
    expect(await hasSyncConsent(svcWith(adult, { error: true }), "catalyst", "a@x.org")).toBe(false);
    expect(await hasSyncConsent(svcWith(adult, { throws: true }), "catalyst", "a@x.org")).toBe(false);
  });
});
