// Which edge of the Manage button the panel hangs from. Prefer opening
// rightward (left edge flush with the button); fall back to leftward only
// when the panel would run off the right edge of the viewport.
export function pickManageAlign(
  buttonLeft: number,
  panelWidth: number,
  viewportWidth: number,
  margin = 8,
): "left" | "right" {
  return buttonLeft + panelWidth <= viewportWidth - margin ? "left" : "right";
}
