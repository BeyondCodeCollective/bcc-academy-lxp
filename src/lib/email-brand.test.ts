import { beforeEach, describe, expect, it, vi } from "vitest";
import { emailBrandFor, fromAddressFor } from "./email-brand";

describe("emailBrandFor / fromAddressFor", () => {
  it("defaults to BCC for null, undefined and unknown", () => {
    expect(emailBrandFor(null).org).toBe("bcc");
    expect(emailBrandFor(undefined).org).toBe("bcc");
  });

  it("swaps the display name and keeps the verified address", () => {
    expect(fromAddressFor("BCC Academy <noreply@mail.bccacademy.io>", "bgc")).toBe("Black Girls Code <noreply@mail.bccacademy.io>");
    expect(fromAddressFor("BCC Academy <noreply@mail.bccacademy.io>", "bcc")).toBe("BCC Academy <noreply@mail.bccacademy.io>");
    expect(fromAddressFor("noreply@mail.bccacademy.io", "bgc")).toBe("Black Girls Code <noreply@mail.bccacademy.io>");
  });
});

describe("learner email sender copy follows the program org", () => {
  const sent: { from: string; html: string; text?: string }[] = [];

  beforeEach(() => {
    sent.length = 0;
    vi.resetModules();
    vi.stubEnv("RESEND_API_KEY", "re_test_never_sent");
    vi.doMock("resend", () => ({
      // The real client is never constructed: every send is captured here.
      Resend: class {
        emails = {
          send: async (m: { from: string; html: string; text?: string }) => {
            sent.push(m);
            return { error: null };
          },
        };
      },
    }));
  });

  const params = {
    to: "learner@example.com",
    parentFirstName: "Sam",
    programName: "Roblox Virtual Bootcamp",
    eventTitle: "Info session",
    eventStartUtc: "2026-12-20T15:00:00Z",
    eventEndUtc: "2026-12-20T16:00:00Z",
    eventTimezone: "America/New_York",
    location: null,
    joinUrl: null,
    attendees: [],
    origin: "https://learn.wearebgc.org",
  };

  it("BGC mail carries the BGC footer, from-name and no BCC copy", async () => {
    const { sendEventRegistrationEmail } = await import("./email");
    await sendEventRegistrationEmail({ ...params, org: "bgc" } as never);
    expect(sent).toHaveLength(1);
    expect(sent[0].from).toMatch(/^Black Girls Code </);
    expect(sent[0].html).toContain("wearebgc.org");
    expect(sent[0].html).toContain("Black Girls Code");
    expect(sent[0].html).not.toContain("wearebcc.org");
    expect(sent[0].html).not.toContain("bcc-logo-email.png");
  });

  it("BCC mail (and mail with no org) keeps the BCC footer", async () => {
    const { sendEventRegistrationEmail } = await import("./email");
    await sendEventRegistrationEmail({ ...params, org: "bcc" } as never);
    await sendEventRegistrationEmail({ ...params } as never);
    for (const m of sent) {
      expect(m.from).toMatch(/^BCC Academy </);
      expect(m.html).toContain("wearebcc.org");
      expect(m.html).toContain("bcc-logo-email.png");
      expect(m.html).not.toContain("Black Girls Code");
    }
  });

  it("sign-in email from-name follows the org", async () => {
    const { sendSignInEmail } = await import("./email");
    await sendSignInEmail({ to: "a@example.com", magicLink: "https://x/y", programName: "Black Girls Code", org: "bgc" });
    expect(sent[0].from).toMatch(/^Black Girls Code </);
  });
  it("BCC host sign-in logo is served by this app (learn.wearebcc.org), not the marketing site", async () => {
    const { sendSignInEmail } = await import("./email");
    await sendSignInEmail({ to: "a@example.com", magicLink: "https://learn.wearebcc.org/auth/confirm?token_hash=abc&type=magiclink", programName: "Catalyst", org: "bcc" });
    expect(sent[0].html).toContain('src="https://learn.wearebcc.org/images/bcc/bcc-logo-email.png"');
    expect(sent[0].html).not.toContain("www.wearebcc.org/images");
  });
  it("sign-in from a wearebcc.org host gets the BCC skin: no BCC Academy, no bccacademy.io, link kept", async () => {
    const { sendSignInEmail } = await import("./email");
    const link = "https://learn.wearebcc.org/auth/confirm?token_hash=abc&type=magiclink";
    await sendSignInEmail({ to: "a@example.com", magicLink: link, programName: "Catalyst", org: "bcc", otpCode: "123456" });
    const m = sent[0];
    expect(m.from).toMatch(/^Beyond Code Collective </);
    expect(m.html).toContain(link);
    expect(m.html).toContain("123456");
    expect(m.html).toContain("programs@wearebcc.org");
    expect(m.text).toContain(link);
    // Only the display name is checked: the sending address stays on the Resend-verified domain.
    for (const body of [m.html, m.text ?? "", m.from.split("<")[0]]) {
      expect(body).not.toMatch(/BCC Academy|bccacademy\.io/i);
      expect(body).not.toMatch(/Black Girls Code|wearebgc/i);
    }
  });

  it("sign-in on a bccacademy.io host keeps the existing look", async () => {
    const { sendSignInEmail } = await import("./email");
    await sendSignInEmail({ to: "a@example.com", magicLink: "https://bccacademy.io/auth/confirm?x=1", programName: "Catalyst", org: "bcc" });
    expect(sent[0].from).toMatch(/^BCC Academy </);
  });

  it("BGC is never reskinned, even if the link were a wearebcc.org one", async () => {
    const { sendSignInEmail } = await import("./email");
    await sendSignInEmail({ to: "a@example.com", magicLink: "https://learn.wearebcc.org/x", programName: "BGC", org: "bgc" });
    expect(sent[0].from).toMatch(/^Black Girls Code </);
    expect(sent[0].html).not.toContain("Beyond Code Collective");
  });

  it("welcome on a wearebcc.org host gets the BCC skin", async () => {
    const { sendWelcomeEmail } = await import("./email");
    await sendWelcomeEmail({
      to: "a@example.com", firstName: "Sam", org: "bcc",
      program: { slug: "catalyst", name: "Catalyst", tagline: "t", organization: "BCC Academy" } as never,
      enrolledTracks: [{ name: "AI Basics", type: "cohort", totalWeeks: 4, sessionTimes: [], instructor: "X" } as never],
      signInUrl: "https://learn.wearebcc.org/invite/tok",
    });
    expect(sent[0].from).toMatch(/^Beyond Code Collective </);
    expect(sent[0].html).toContain("https://learn.wearebcc.org/invite/tok");
    expect(sent[0].html).not.toMatch(/BCC Academy|bccacademy\.io/i);
  });
});
