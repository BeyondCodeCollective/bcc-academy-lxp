import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./actions", () => ({ saveTrackOverview: vi.fn() }));
vi.mock("./actions-tracks", () => ({ saveTrackOverview: vi.fn() }));
vi.mock("./actions-misc", () => ({ createAnnouncement: vi.fn(), deleteAnnouncement: vi.fn() }));

import { OfficeHoursEditor } from "./office-hours-editor";
import { AnnouncementsManager } from "./announcements-manager";
import { ExitSurveyPanel } from "./exit-survey-panel";

describe("admin Overview declutter", () => {
  it("collapses an empty Schedule to one quiet line with an Add button", () => {
    const html = renderToStaticMarkup(
      createElement(OfficeHoursEditor, { trackSlug: "t", programSlug: "p", initial: [] }),
    );
    expect(html).toContain("No sessions yet");
    expect(html).not.toContain("Save schedule");
  });

  it("shows the full Schedule editor and Save once it has content", () => {
    const html = renderToStaticMarkup(
      createElement(OfficeHoursEditor, {
        trackSlug: "t",
        programSlug: "p",
        initial: [{ date: "2026-12-10", time: "1pm", title: "OH", description: "" }],
      }),
    );
    expect(html).toContain("Save schedule");
  });

  it("collapses empty Announcements, expands with content", () => {
    const tracks = [{ slug: "t", name: "T" }];
    const empty = renderToStaticMarkup(
      createElement(AnnouncementsManager, { announcements: [], tracks, programSlug: "p" }),
    );
    expect(empty).toContain("None active");
    const full = renderToStaticMarkup(
      createElement(AnnouncementsManager, {
        announcements: [
          { id: "1", message: "Hello class", track_slug: null, created_at: "2026-12-01T00:00:00Z", expires_at: "2027-12-01T00:00:00Z" },
        ],
        tracks,
        programSlug: "p",
      }),
    );
    expect(full).toContain("Hello class");
    expect(full).toContain("New announcement");
  });

  it("keeps the exit survey checkbox with its copy when embedded in Settings", () => {
    const html = renderToStaticMarkup(
      createElement(ExitSurveyPanel, { trackSlug: "t", programSlug: "p", initialEnabled: true, embedded: true }),
    );
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("Exit survey after each session");
    expect(html).not.toContain("panel-form");
  });
});
