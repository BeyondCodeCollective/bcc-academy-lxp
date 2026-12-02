/** WCAG relative luminance of a 6-digit hex color ("#rrggbb"). */
function luminance(hex: string): number {
  const n = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(n.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two 6-digit hex colors, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Black or white, whichever reads better on `bg`. Malformed input gets white,
 *  the old hardcoded behavior. */
export function readableTextOn(bg: string): "#000000" | "#ffffff" {
  if (!/^#[0-9a-fA-F]{6}$/.test(bg)) return "#ffffff";
  return contrastRatio(bg, "#000000") > contrastRatio(bg, "#ffffff") ? "#000000" : "#ffffff";
}
