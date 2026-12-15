import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/login/actions", () => ({ verifyLoginCode: vi.fn() }));
vi.mock("./quick-actions", () => ({ quickRegisterForEvent: vi.fn() }));
vi.mock("./quick-details-actions", () => ({ saveRegistrationDetails: vi.fn() }));

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuickRegisterForm } from "./quick-register-form";
import { QuickDetails } from "./quick-details";
import { visibleGroups } from "@/lib/events-register";

const base = {
  eventSlug: "code-night",
  eventTitle: "Code Night",
  when: "Saturday",
  waitlist: false,
  spotsLeft: null as number | null,
  showSeats: true,
  maxAttendees: 1,
  hiddenQuestions: [] as string[],
  signedInEmail: null,
};
const render = (over: Partial<typeof base> = {}) => renderToStaticMarkup(createElement(QuickRegisterForm, { ...base, ...over }));

const ALL_OFF = ["phone", "city_state", "zip", "grade", "school_name", "school_type", "gender", "race_ethnicity", "tshirt_size", "experience_level", "emergency_contact", "allergies", "eligibility"];

describe("BCC registration form marketing consent", () => {
  it("shows the unticked BCC-only checkbox and no second date field or guardian box up front", () => {
    const html = render();
    expect(html).toContain("Send me news and opportunities from Beyond Code Collective");
    expect(html).not.toMatch(/Black Girls Code|BGC/);
    expect(html).not.toMatch(/type="checkbox"[^>]*checked/);
    expect(html).not.toContain("parent or guardian and agree");
    expect(html.match(/type="date"/g)).toHaveLength(1);
  });
});

describe("BCC registration form", () => {
  it("always asks names, email and date of birth, with exactly one submit button", () => {
    const html = render({ hiddenQuestions: ALL_OFF });
    for (const label of ["First name", "Last name", "Email", "Date of birth"]) expect(html).toContain(`>${label}</label>`);
    expect(html.match(/type="submit"/g)).toHaveLength(1);
    expect(html).not.toContain("More about you");
  });

  it("step one never shows the optional questions, even with every one ticked", () => {
    const html = render();
    for (const q of ["Cell phone", "City, state", "Zip code", "Current grade", "School name", "School type", "Gender", "Race / ethnicity", "T-shirt size", "Coding experience", "Emergency contact", "Food allergies"]) expect(html).not.toContain(q);
    expect(html).toContain("Step 1 of 2");
    expect(html).toContain("Next, a few optional details.");
    expect(html).toContain(">Continue<");
    expect(html).not.toContain(">Register<");
  });

  it("with no questions ticked, step one says that is all and there is no step two to show", () => {
    expect(render({ hiddenQuestions: ALL_OFF })).toContain("That is all we need.");
    expect(visibleGroups(ALL_OFF)).toEqual([]);
  });

  it("offers extra guests only up to the attendee limit", () => {
    expect(render({ maxAttendees: 1 })).not.toContain("Add a guest");
    expect(render({ maxAttendees: 4 })).toContain("Add a guest (1 of 4)");
  });

  it("full with a waitlist turns the form into a waitlist signup", () => {
    const html = render({ waitlist: true, spotsLeft: 0 });
    expect(html).toContain("Join the waitlist");
    expect(html).not.toContain(">Register<");
  });

  it("open event with questions reads Continue, never the waitlist", () => {
    const html = render({ spotsLeft: 5 });
    expect(html).toContain(">Continue<");
    expect(html).not.toContain("Join the waitlist");
  });

  it("with no questions ticked: no step markers, the button says Register", () => {
    const html = render({ hiddenQuestions: ALL_OFF, spotsLeft: 5 });
    expect(html).toContain(">Register<");
    expect(html).not.toContain("Step 1 of 2");
    expect(html).not.toContain(">Continue<");
  });
});

const details = {
  eventSlug: "code-night",
  // The BCC page always hides the BGC-only question; mirror that here.
  hiddenQuestions: ["eligibility"] as string[],
  names: ["Ada Lovelace"],
  tokens: ["11111111-1111-4111-8111-111111111111"],
  onFinish: () => {},
};
const renderDetails = (over: Partial<Parameters<typeof QuickDetails>[0]> = {}) => renderToStaticMarkup(createElement(QuickDetails, { ...details, ...over }));

describe("BCC registration, step two", () => {
  it("is headed Step 2 of 2, with no success message yet, Finish registration and Skip", () => {
    const html = renderDetails();
    expect(html).toContain("Step 2 of 2: a few details");
    expect(html).not.toContain("You&#x27;re in");
    expect(html).not.toContain("Help us get to know you");
    expect(html).toContain(">Finish registration<");
    expect(html).toContain(">Skip<");
    expect(html.match(/type="submit"/g)).toHaveLength(1);
  });

  it("groups the ticked questions into collapsed, labeled sections", () => {
    const html = renderDetails();
    for (const g of ["How to reach you", "About you", "School", "Emergency and allergies"]) expect(html).toContain(g);
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(4);
    expect(html).not.toContain("Cell phone");
  });

  it("opens one group at a time and shows only its questions", () => {
    const html = renderDetails({ initialOpen: "school" });
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(1);
    expect(html).toContain("Current grade");
    expect(html).toContain("School name");
    expect(html).not.toContain("Cell phone");
    expect(html).not.toContain("Food allergies");
  });

  it("leaves out a group when none of its questions are ticked", () => {
    const html = renderDetails({ hiddenQuestions: ["phone", "city_state", "zip", "gender", "race_ethnicity", "tshirt_size", "experience_level", "eligibility"] });
    expect(html).toContain("School");
    expect(html).toContain("Emergency and allergies");
    expect(html).not.toContain("How to reach you");
    expect(html).not.toContain("About you");
  });

  it("asks guests the same per-person questions inside the open group, under their name", () => {
    const html = renderDetails({ initialOpen: "school", names: ["Ada Lovelace", "Grace Hopper"], tokens: ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"] });
    expect(html).toContain("Ada Lovelace");
    expect(html).toContain("Grace Hopper");
    expect(html.match(/Current grade/g)).toHaveLength(2);
  });

  it("registrant-only contact questions are asked once, not per guest", () => {
    const html = renderDetails({ initialOpen: "contact", names: ["Ada Lovelace", "Grace Hopper"], tokens: ["a", "b"] });
    expect(html.match(/Cell phone/g)).toHaveLength(1);
  });

  it("skip is a plain button, not a second submit", () => {
    expect(renderDetails()).toMatch(/<button type="button"[^>]*>Skip<\/button>/);
  });
});
