import { describe, expect, it } from "vitest";
import { getProgramByDomain } from "./index";
import { shouldRedirectEventsToLearn, shouldRedirectLibraryToLearn, shouldRedirectRootToLearn, shouldServeEventsAtRoot } from "./entryway";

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
  it("no longer serves events at / (it redirects to Learn instead)", () => {
    expect(shouldServeEventsAtRoot(bcc)).toBe(false);
  });
  it("redirects only a signed-out, path-exact / on the bcc brand", () => {
    expect(shouldRedirectRootToLearn(bcc)).toBe(true);
    for (const pathname of ["/login", "/signup", "/events", "/events/x", "/library"]) {
      expect(shouldRedirectRootToLearn({ ...bcc, pathname })).toBe(false);
    }
    expect(shouldRedirectRootToLearn({ ...bcc, signedIn: true })).toBe(false);
    expect(shouldRedirectRootToLearn({ ...bcc, previewOverride: true })).toBe(false);
    expect(shouldRedirectRootToLearn({ ...bcc, brand: null })).toBe(false);
    expect(shouldRedirectRootToLearn({ ...bcc, brand: "bgc" })).toBe(false);
  });
});

describe("shouldRedirectEventsToLearn", () => {
  it("is true only for the events list on the bcc brand", () => {
    expect(shouldRedirectEventsToLearn({ pathname: "/events", brand: "bcc" })).toBe(true);
    expect(shouldRedirectEventsToLearn({ pathname: "/events/", brand: "bcc" })).toBe(true);
    expect(shouldRedirectEventsToLearn({ pathname: "/events/x", brand: "bcc" })).toBe(false);
    expect(shouldRedirectEventsToLearn({ pathname: "/events/x/register", brand: "bcc" })).toBe(false);
    expect(shouldRedirectEventsToLearn({ pathname: "/events", brand: "bgc" })).toBe(false);
    expect(shouldRedirectEventsToLearn({ pathname: "/events", brand: null })).toBe(false);
  });
});

describe("shouldRedirectLibraryToLearn", () => {
  it("is true only for the Library index on the bcc brand", () => {
    expect(shouldRedirectLibraryToLearn({ pathname: "/library", brand: "bcc" })).toBe(true);
    expect(shouldRedirectLibraryToLearn({ pathname: "/library/", brand: "bcc" })).toBe(true);
    expect(shouldRedirectLibraryToLearn({ pathname: "/library/x", brand: "bcc" })).toBe(false);
    expect(shouldRedirectLibraryToLearn({ pathname: "/library/x/part-1", brand: "bcc" })).toBe(false);
    expect(shouldRedirectLibraryToLearn({ pathname: "/library", brand: "bgc" })).toBe(false);
    expect(shouldRedirectLibraryToLearn({ pathname: "/library", brand: null })).toBe(false);
  });
});
