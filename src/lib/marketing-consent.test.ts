import { beforeEach, describe, expect, it, vi } from "vitest";

const enqueue = vi.hoisted(() => vi.fn(async () => {}));
const capture = vi.hoisted(() => vi.fn(async () => {}));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/contact-sync", () => ({ enqueueContactSync: enqueue, enqueueContactEvent: vi.fn(), eventQueueEnabled: () => false }));
vi.mock("@/lib/contacts", () => ({ captureContact: capture }));
vi.mock("@/lib/programs/brand", () => ({ orgForProgram: async () => "bcc" }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => ({ rpc }) }));

import { captureMarketingConsent } from "./marketing-consent";
import { MARKETING_CONSENT_COPY } from "./marketing-consent-copy";

const base = {
  email: "a@x.org",
  programSlug: "catalyst",
  role: "learner" as const,
  source: { type: "signup" as const, table: "join_form", ref: "a@x.org" },
};

beforeEach(() => {
  enqueue.mockClear();
  capture.mockClear();
  rpc.mockReset().mockResolvedValue({ data: [{ out_status: "opted_in" }], error: null });
});

describe("captureMarketingConsent", () => {
  it("does nothing when the box was not ticked", async () => {
    await captureMarketingConsent({ ...base, marketing: { consent: false, source: "join_form", dateOfBirth: "1990-01-01" } });
    await captureMarketingConsent({ ...base, marketing: null });
    expect(rpc).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("holds back a ticked box with no date of birth, unless the server knows the person is an adult", async () => {
    await captureMarketingConsent({ ...base, marketing: { consent: true, source: "join_form" } });
    expect(rpc).not.toHaveBeenCalled();
    await captureMarketingConsent({ ...base, assumeAdult: true, marketing: { consent: true, source: "event_registration" } });
    expect(rpc).toHaveBeenCalledOnce();
    expect(enqueue).toHaveBeenCalledOnce();
  });

  it("records the consent with its source and queues an adult", async () => {
    await captureMarketingConsent({ ...base, marketing: { consent: true, source: "join_form", dateOfBirth: "1990-01-01" } });
    expect(rpc).toHaveBeenCalledWith("record_marketing_consent", expect.objectContaining({ p_source: "join_form", p_guardian: false, p_brand: "bcc" }));
    expect(enqueue).toHaveBeenCalledOnce();
  });

  it("does not queue when the database leaves an under-18 contact unconsented (no guardian)", async () => {
    rpc.mockResolvedValue({ data: [{ out_status: "unknown" }], error: null });
    const year = new Date().getUTCFullYear();
    await captureMarketingConsent({ ...base, marketing: { consent: true, source: "join_form", dateOfBirth: `${year - 15}-01-01` } });
    expect(rpc).toHaveBeenCalledWith("record_marketing_consent", expect.objectContaining({ p_guardian: false }));
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("passes guardian consent through for an under-18 contact", async () => {
    const year = new Date().getUTCFullYear();
    await captureMarketingConsent({ ...base, marketing: { consent: true, guardian: true, source: "join_form", dateOfBirth: `${year - 15}-01-01` } });
    expect(rpc).toHaveBeenCalledWith("record_marketing_consent", expect.objectContaining({ p_guardian: true }));
  });

  it("never throws when recording fails, and queues nothing", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "function missing" } });
    await expect(captureMarketingConsent({ ...base, marketing: { consent: true, source: "join_form", dateOfBirth: "1990-01-01" } })).resolves.toBeUndefined();
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe("consent copy", () => {
  it("names only its own brand", () => {
    expect(MARKETING_CONSENT_COPY.bcc.label).toBe("Send me news and opportunities from Beyond Code Collective");
    expect(MARKETING_CONSENT_COPY.bgc.label).toBe("Send me news and opportunities from Black Girls Code");
    expect(JSON.stringify(MARKETING_CONSENT_COPY.bcc)).not.toMatch(/black girls code|bgc/i);
    expect(JSON.stringify(MARKETING_CONSENT_COPY.bgc)).not.toMatch(/beyond code|bcc/i);
  });
});
