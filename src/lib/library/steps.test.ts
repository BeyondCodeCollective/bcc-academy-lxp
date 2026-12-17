import { describe, expect, it } from "vitest";
import { allChecked, cleanChecklist, firstOpenIndex, formatTime, normalizeChecked, safeCodeUrl, toggleChecked } from "./steps";

describe("step progress", () => {
  it("keeps only real checklist strings", () => {
    expect(cleanChecklist([" Add the view ", "", 3, null, "Run it"])).toEqual(["Add the view", "Run it"]);
    expect(cleanChecklist("nope")).toEqual([]);
  });
  it("normalizes ticked indexes: in range, whole, unique, sorted", () => {
    expect(normalizeChecked([2, 0, 2, 7, -1, 1.5, "1"], 3)).toEqual([0, 2]);
    expect(normalizeChecked(null, 3)).toEqual([]);
  });
  it("toggles one box without touching the others", () => {
    expect(toggleChecked([0], 2, true, 3)).toEqual([0, 2]);
    expect(toggleChecked([0, 2], 0, false, 3)).toEqual([2]);
    expect(toggleChecked([0], 9, true, 3)).toEqual([0]);
  });
  it("unlocks Next only when every box is ticked", () => {
    expect(allChecked(3, [0, 1])).toBe(false);
    expect(allChecked(3, [0, 1, 2])).toBe(true);
    expect(allChecked(3, [0, 1, 1, 9])).toBe(false);
    expect(allChecked(0, [])).toBe(true);
  });
  it("opens on the first step not done, or the last when all are done", () => {
    const steps = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(firstOpenIndex(steps, new Set())).toBe(0);
    expect(firstOpenIndex(steps, new Set(["a"]))).toBe(1);
    expect(firstOpenIndex(steps, new Set(["a", "b", "c"]))).toBe(2);
  });
  it("formats start times and accepts only https zips", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(83)).toBe("1:23");
    expect(safeCodeUrl("https://x.supabase.co/storage/v1/object/public/code-along/a.zip")).toMatch(/^https/);
    expect(safeCodeUrl("javascript:alert(1)")).toBeNull();
    expect(safeCodeUrl("http://x/a.zip")).toBeNull();
  });
});
