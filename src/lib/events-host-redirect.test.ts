import { describe, expect, it } from "vitest";
import { eventHostRedirect } from "./events-host-redirect";

const reg = "/events/beyond-lab-jan-12/register";

describe("eventHostRedirect", () => {
  it("sends a BCC event on the apex to the BCC learn host, keeping the query", () => {
    expect(eventHostRedirect("bcc", "bccacademy.io", reg, "?ref=email")).toBe(`https://learn.wearebcc.org${reg}?ref=email`);
  });
  it("sends a BCC event on the BGC learn host to the BCC learn host", () => {
    expect(eventHostRedirect("bcc", "learn.wearebgc.org", "/events/x", "")).toBe("https://learn.wearebcc.org/events/x");
  });
  it("leaves a BCC event on the BCC host alone", () => {
    expect(eventHostRedirect("bcc", "learn.wearebcc.org", reg, "")).toBeNull();
  });
  it("leaves a BGC event alone on the BGC host and on the apex", () => {
    expect(eventHostRedirect("bgc", "learn.wearebgc.org", reg, "")).toBeNull();
    expect(eventHostRedirect("bgc", "bccacademy.io", reg, "")).toBeNull();
  });
  it("never redirects on localhost or previews", () => {
    expect(eventHostRedirect("bcc", "localhost:3000", reg, "")).toBeNull();
    expect(eventHostRedirect("bcc", "app-git-x.vercel.app", reg, "")).toBeNull();
  });
});
