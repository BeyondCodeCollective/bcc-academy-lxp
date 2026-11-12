import { describe, expect, it } from "vitest";
import { sanitizeRichText } from "./sanitize-rich-text";

describe("sanitizeRichText", () => {
  it("keeps what the editor produces", () => {
    const html =
      '<h2>Week 1</h2><p>Hello <strong>there</strong> <em>you</em> <u>all</u></p><ul><li>one</li></ul>' +
      '<p><a href="https://example.test/a" class="text-accent underline">link</a></p>' +
      '<img src="https://example.test/i.png" alt="x" class="rounded-lg max-w-full h-auto" />';
    expect(sanitizeRichText(html)).toBe(html);
  });

  it("drops script, event handlers and unknown tags but keeps their text", () => {
    const out = sanitizeRichText(
      '<p onclick="x()">hi</p><script>bad()</script><img src="https://example.test/i.png" onerror="x()"><iframe src="https://example.test"></iframe><style>p{}</style><div>kept text</div>',
    );
    expect(out).toBe('<p>hi</p><img src="https://example.test/i.png" />kept text');
  });

  it("drops non-web link and image schemes", () => {
    expect(sanitizeRichText('<a href="javascript:x()">a</a>')).toBe("<a>a</a>");
    expect(sanitizeRichText('<img src="data:image/svg+xml,x">')).toBe("<img />");
  });

  it("forces rel on new-tab links and returns empty for empty input", () => {
    expect(sanitizeRichText('<a href="https://example.test" target="_blank">a</a>')).toBe(
      '<a href="https://example.test" target="_blank" rel="noopener noreferrer">a</a>',
    );
    expect(sanitizeRichText(null)).toBe("");
  });
});
