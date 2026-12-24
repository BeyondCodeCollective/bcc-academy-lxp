import sanitizeHtml from "sanitize-html";

// Course and session descriptions are HTML that instructors write (builder
// editor, AI import, seed rows). Sanitised where it is rendered, so rows that
// are already stored are covered too. Server only: keep it out of client bundles.
const COLOR = [/^#[0-9a-f]{3,8}$/i, /^(rgb|hsl)a?\([\d\s.,%/]+\)$/i, /^[a-z]+$/i];

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "p", "br", "hr", "div", "span", "h1", "h2", "h3", "h4", "h5", "h6",
    "strong", "b", "em", "i", "u", "s", "del", "mark", "sub", "sup", "small",
    "ul", "ol", "li", "blockquote", "pre", "code", "a", "img", "figure", "figcaption",
    "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption",
    "details", "summary", "iframe", "video", "source",
  ],
  allowedAttributes: {
    "*": ["class", "style", "title", "dir", "align"],
    a: ["href", "name", "target", "rel"],
    img: ["src", "alt", "width", "height", "loading"],
    ol: ["start", "type"],
    li: ["value"],
    th: ["colspan", "rowspan", "scope"],
    td: ["colspan", "rowspan"],
    iframe: ["src", "width", "height", "allow", "allowfullscreen", "frameborder", "loading"],
    video: ["src", "controls", "width", "height", "poster", "preload", "playsinline"],
    source: ["src", "type"],
  },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesByTag: { img: ["http", "https", "data"] },
  allowedIframeHostnames: [
    "www.youtube.com", "www.youtube-nocookie.com", "player.vimeo.com",
    "www.loom.com", "docs.google.com", "drive.google.com",
  ],
  allowIframeRelativeUrls: false,
  allowedStyles: {
    "*": {
      color: COLOR,
      "background-color": COLOR,
      "text-align": [/^(left|right|center|justify)$/],
      "text-decoration": [/^(underline|line-through|none)$/],
      "font-weight": [/^(normal|bold|[1-9]00)$/],
      "font-style": [/^(normal|italic)$/],
    },
  },
  transformTags: {
    // A new tab must not get a handle back to this page.
    a: (tagName, attribs) => ({
      tagName,
      attribs: attribs.target ? { ...attribs, rel: "noopener noreferrer" } : attribs,
    }),
  },
};

export function sanitizeCourseHtml(html: string): string {
  return sanitizeHtml(html, OPTIONS);
}
