import { describe, expect, it } from "vitest";
import { sanitizeCourseHtml } from "./course-html";

describe("sanitizeCourseHtml", () => {
  it("strips scripts, event handlers and script URLs", () => {
    const out = sanitizeCourseHtml(
      '<p onclick="x()">Hi<script>alert(1)</script></p><img src="https://a.org/a.png" onerror="alert(2)">' +
        '<a href="javascript:alert(3)">a</a><a href="JaVaScRiPt&#58;alert(4)">b</a><svg onload="alert(5)"></svg>' +
        '<iframe srcdoc="<script>alert(6)</script>" src="https://evil.example/x"></iframe>' +
        '<form action="https://evil.example"><input></form><style>body{display:none}</style>' +
        '<div style="position:fixed;background-image:url(https://evil.example/x)">d</div>',
    );
    expect(out).not.toMatch(/script|onclick|onerror|onload|alert|srcdoc|evil\.example|<svg|<form|<style|position/i);
    expect(out).toContain('<img src="https://a.org/a.png" />');
  });

  it("keeps what the course editor and seeded rows use", () => {
    const html =
      '<h2>Week</h2><h3>Day</h3><p><strong>a</strong> <em>b</em> <u>c</u> <s>d</s></p><ul><li><p>e</p></li></ul>' +
      '<ol start="2"><li>f</li></ol><blockquote><p>g</p></blockquote><pre><code class="language-js">h()</code></pre><hr />' +
      '<a class="text-accent underline" href="https://a.org">i</a><img class="rounded-lg" src="https://a.org/x.png" alt="x" />';
    expect(sanitizeCourseHtml(html)).toBe(html);
  });

  it("adds rel to new-tab links and keeps known video embeds", () => {
    expect(sanitizeCourseHtml('<a href="https://a.org" target="_blank">a</a>')).toContain('rel="noopener noreferrer"');
    expect(sanitizeCourseHtml('<iframe src="https://www.youtube.com/embed/abc"></iframe>')).toContain("youtube.com/embed/abc");
  });

  it("leaves plain text readable", () => {
    expect(sanitizeCourseHtml("Line one\nLine two & three")).toBe("Line one\nLine two &amp; three");
  });
});
