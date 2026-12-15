import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/login/actions", () => ({ verifyLoginCode: vi.fn() }));
vi.mock("./quick-actions", () => ({ quickRegisterForEvent: vi.fn() }));

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuickRegisterForm } from "./quick-register-form";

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

describe("BCC registration form", () => {
  it("always asks names, email and date of birth, with exactly one submit button", () => {
    const html = render({ hiddenQuestions: ALL_OFF });
    for (const label of ["First name", "Last name", "Email", "Date of birth"]) expect(html).toContain(`>${label}</label>`);
    expect(html.match(/type="submit"/g)).toHaveLength(1);
    expect(html).not.toContain("More about you");
  });

  it("asks every question the admin left ticked, and none that were unticked", () => {
    const html = render({ hiddenQuestions: ALL_OFF.filter((k) => !["phone", "grade", "allergies"].includes(k)) });
    expect(html).toContain("Cell phone");
    expect(html).toContain("Current grade");
    expect(html).toContain("Food allergies or restrictions");
    for (const gone of ["Zip code", "City, state", "School name", "T-shirt size", "Gender", "Emergency contact name", "Coding experience"]) expect(html).not.toContain(gone);
  });

  it("with nothing switched off, shows the full question set", () => {
    const html = render();
    for (const q of ["Cell phone", "City, state", "Zip code", "Current grade", "School name", "School type", "Gender", "Race / ethnicity", "T-shirt size", "Coding experience", "Emergency contact name", "Food allergies or restrictions"]) expect(html).toContain(q);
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

  it("open event reads Register, never the waitlist", () => {
    const html = render({ spotsLeft: 5 });
    expect(html).toContain(">Register<");
    expect(html).not.toContain("Join the waitlist");
  });
});
