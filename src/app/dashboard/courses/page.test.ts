import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  role: "student" as string,
  previewing: false,
}));

class Redirected extends Error {
  constructor(public to: string) {
    super(to);
  }
}

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirected(to);
  },
}));
vi.mock("@/lib/auth/session", () => ({
  getSessionContext: async () => ({ student: { role: mocks.role } }),
}));
vi.mock("@/lib/auth/preview-mode", () => ({
  isPreviewingAsStudent: async () => mocks.previewing,
}));

import CoursesIndexPage from "./page";

async function target() {
  try {
    await CoursesIndexPage();
  } catch (e) {
    if (e instanceof Redirected) return e.to;
    throw e;
  }
  return null;
}

describe("/dashboard/courses", () => {
  beforeEach(() => {
    mocks.role = "student";
    mocks.previewing = false;
  });

  it("sends a student straight home, not via the admin hub", async () => {
    expect(await target()).toBe("/dashboard");
  });

  it("sends staff previewing as a student straight home", async () => {
    mocks.role = "admin";
    mocks.previewing = true;
    expect(await target()).toBe("/dashboard");
  });

  it("sends an admin to the course hub", async () => {
    mocks.role = "admin";
    expect(await target()).toBe("/dashboard/admin");
  });
});
