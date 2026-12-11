import { afterEach, describe, expect, it } from "vitest";
import { overlayEvents } from "./events-overlay";

const OLD = process.env.EVENTS_OVERLAY_DIR;
afterEach(() => { if (OLD === undefined) delete process.env.EVENTS_OVERLAY_DIR; else process.env.EVENTS_OVERLAY_DIR = OLD; });

describe("events overlay (local preview only)", () => {
  it("is empty unless EVENTS_OVERLAY_DIR is set", () => {
    delete process.env.EVENTS_OVERLAY_DIR;
    expect(overlayEvents("p")).toEqual([]);
  });
  it("is empty without a program id", () => {
    process.env.EVENTS_OVERLAY_DIR = "/nonexistent";
    expect(overlayEvents(null)).toEqual([]);
  });
});
