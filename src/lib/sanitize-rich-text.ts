import sanitizeHtml from "sanitize-html";

/**
 * Stored rich text (course and session descriptions) is written by the
 * RichTextEditor, but the column also receives imported and AI-drafted text,
 * so it is treated as untrusted at the point it is rendered as HTML.
 *
 * The allowlist is what the editor can produce (StarterKit, underline, link,
 * image). Anything else is dropped, text content is kept.
 */
export function sanitizeRichText(html: string | null | undefined): string {
  if (!html) return "";
  return sanitizeHtml(html, {
    allowedTags: [
      "p", "br", "hr", "strong", "b", "em", "i", "u", "s", "code", "pre", "blockquote",
      "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "a", "img",
    ],
    allowedAttributes: {
      a: ["href", "target", "rel", "class"],
      img: ["src", "alt", "title", "width", "height", "class"],
      ol: ["start"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["http", "https"] },
    // A link that opens a new tab must not hand the opener to the target.
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: attribs.target === "_blank" ? { ...attribs, rel: "noopener noreferrer" } : attribs,
      }),
    },
  });
}
