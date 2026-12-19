import { describe, expect, it } from "vitest";
import { getProgramByDomain } from "./index";
import { shouldServeEventsAtRoot, shouldSendToLearnAtRoot } from "./entryway";

const base = { pathname: "/", programSlug: "bgc", signedIn: false, previewOverride: false };

describe("shouldServeEventsAtRoot", () => {
  it("serves events to logged-out visitors of the BGC host", () => {
    expect(shouldServeEventsAtRoot(base)).toBe(true);
    expect(shouldServeEventsAtRoot({ ...base, programSlug: getProgramByDomain("learn.wearebgc.org").slug })).toBe(true);
  });
  it("keeps signed-in learners on the dashboard path", () => {
    expect(shouldServeEventsAtRoot({ ...base, signedIn: true })).toBe(false);
  });
  it("leaves other paths alone (login, auth, invite, join)", () => {
    for (const pathname of ["/login", "/auth/confirm", "/invite/x", "/join/bgc", "/events"]) {
      expect(shouldServeEventsAtRoot({ ...base, pathname })).toBe(false);
    }
  });
  it("does not change other hosts", () => {
    for (const host of ["bccacademy.io", "learn.wearebcc.org", "forte.bccacademy.io"]) {
      expect(shouldServeEventsAtRoot({ ...base, programSlug: getProgramByDomain(host).slug })).toBe(false);
    }
  });
  it("respects the ?as= preview override", () => {
    expect(shouldServeEventsAtRoot({ ...base, previewOverride: true })).toBe(false);
  });
});

describe("BCC front door (learn.wearebcc.org)", () => {
  const bcc = { ...base, programSlug: getProgramByDomain("learn.wearebcc.org").slug, brand: "bcc" as const };
  it("no longer serves events at the root", () => {
    expect(shouldServeEventsAtRoot(bcc)).toBe(false);
  });
  it("sends logged-out visitors to the Learn page", () => {
    expect(shouldSendToLearnAtRoot(bcc)).toBe(true);
  });
  it("keeps signed-in learners, other paths, ?as= previews and the apex on their normal route", () => {
    expect(shouldSendToLearnAtRoot({ ...bcc, signedIn: true })).toBe(false);
    expect(shouldSendToLearnAtRoot({ ...bcc, pathname: "/login" })).toBe(false);
    expect(shouldSendToLearnAtRoot({ ...bcc, previewOverride: true })).toBe(false);
    expect(shouldSendToLearnAtRoot({ ...bcc, brand: null })).toBe(false);
  });
});
