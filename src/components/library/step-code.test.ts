// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { StepCode } from "./step-code";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CODE = "struct Song {\n  let title: String\n}";
let host: HTMLDivElement;
let root: Root;
const writeText = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  vi.useFakeTimers();
  writeText.mockClear();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement(StepCode, { id: "s1", code: CODE, html: null })));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const button = (name: RegExp) => [...host.querySelectorAll("button")].find((b) => name.test(b.textContent ?? ""))!;

describe("StepCode", () => {
  it("copies the code, shows Copied, then goes back after about two seconds", async () => {
    await act(async () => button(/copy code/i).click());
    expect(writeText).toHaveBeenCalledWith(CODE);
    expect(button(/copied/i).getAttribute("aria-label")).toBe("Code copied");
    act(() => { vi.advanceTimersByTime(2100); });
    expect(button(/copy code/i)).toBeTruthy();
    expect(host.textContent).not.toContain("Copied");
  });

  it("keeps the code box collapsed until Show code is pressed, and Hide code closes it", () => {
    const box = host.querySelector("#code-s1") as HTMLElement;
    expect(box.hidden).toBe(true);
    expect(button(/show code/i).getAttribute("aria-expanded")).toBe("false");
    act(() => button(/show code/i).click());
    expect(box.hidden).toBe(false);
    expect(box.textContent).toContain("Paste into Xcode");
    expect(box.textContent).toContain("struct Song");
    act(() => button(/hide code/i).click());
    expect(box.hidden).toBe(true);
  });
});

describe("StepPanel without code", () => {
  it("renders no code UI for a step with no code", async () => {
    vi.doMock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
    vi.doMock("@/lib/library/actions", () => ({ completeStep: async () => ({ ok: true }), setStepChecked: async () => ({ ok: true }) }));
    vi.doMock("@/components/library/player", () => ({ usePlayerSeek: () => () => {} }));
    const { StepPanel } = await import("./step-panel");
    const step = { id: "a", position: 1, title: "Make a model", body: null, start_seconds: 0, checklist: ["One"], code_url: null, code: null, code_language: "swift" };
    const html = renderToStaticMarkup(createElement(StepPanel, { steps: [step], progress: {}, nextHref: "/library", nextLabel: "Done" }));
    expect(html).toContain("Make a model");
    expect(html).not.toMatch(/copy code|show code|paste into xcode/i);
  });
});
