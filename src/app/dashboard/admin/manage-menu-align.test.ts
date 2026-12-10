import { describe, expect, it } from "vitest";
import { pickManageAlign } from "./manage-menu-align";

describe("pickManageAlign", () => {
  it("opens rightward when the button sits at the left of the content", () => {
    expect(pickManageAlign(280, 576, 1440)).toBe("left");
  });
  it("opens leftward when the button sits at the right edge", () => {
    expect(pickManageAlign(1300, 576, 1440)).toBe("right");
  });
  it("opens leftward on a phone when a right-hand button would overflow", () => {
    expect(pickManageAlign(300, 224, 390)).toBe("right");
  });
  it("opens rightward on a phone when the button is at the left", () => {
    expect(pickManageAlign(16, 224, 390)).toBe("left");
  });
});
