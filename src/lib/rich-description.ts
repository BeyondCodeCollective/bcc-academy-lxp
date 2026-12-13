// Event descriptions are plain text or a small, safe subset of HTML (paragraphs,
// line breaks, bold, italic, links, lists, headings). The Hivebrite importer
// stores that subset so formatting survives; the detail page sanitizes again at
// render time, so nothing stored in the database can inject markup.
// No imports: scripts/scrape-hivebrite-events.mjs loads this file directly.

const NAMED: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…" };

/** Decode the entities Hivebrite emits (named and numeric) to characters. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

const escapeText = (s: string) => s.replace(/&(?!#?\w+;)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const BLOCK_RENAME: Record<string, string> = { div: "p", h1: "h3", h2: "h3", h3: "h3", h4: "h4", h5: "h4", h6: "h4", b: "strong", i: "em" };
const BLOCKS = new Set(["p", "ul", "ol", "h3", "h4"]);
const KEEP = new Set(["p", "strong", "em", "ul", "ol", "li", "h3", "h4", "a"]);

function safeHref(raw: string): string | null {
  try {
    const u = new URL(decodeEntities(raw).trim());
    return ["https:", "http:", "mailto:"].includes(u.protocol) ? u.href.replace(/&/g, "&amp;").replace(/"/g, "%22").replace(/</g, "%3C").replace(/>/g, "%3E") : null;
  } catch {
    return null;
  }
}

/** Reduce arbitrary HTML to the allowed subset. Idempotent. */
export function sanitizeDescriptionHtml(input: string): string {
  const src = input.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "");
  const out: string[] = [];
  const stack: string[] = [];
  let last = 0;
  const text = (t: string) => out.push(escapeText(t.replace(/&nbsp;/gi, " ").replace(/ /g, " ")));
  for (const m of src.matchAll(/<(\/?)([a-z][a-z0-9]*)\b([^>]*)>/gi)) {
    text(src.slice(last, m.index));
    last = m.index + m[0].length;
    const closing = m[1] === "/";
    const raw = m[2].toLowerCase();
    const name = BLOCK_RENAME[raw] ?? raw;
    if (raw === "br") { if (!closing) out.push("<br>"); continue; }
    if (!KEEP.has(name)) continue;
    if (closing) {
      const at = stack.lastIndexOf(name);
      if (at < 0) continue;
      while (stack.length > at) out.push(`</${stack.pop()}>`);
      continue;
    }
    if (name === "a") {
      const href = safeHref(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[3])?.slice(1).find(Boolean) ?? "");
      if (!href) continue;
      stack.push("a");
      out.push(`<a href="${href}">`);
      continue;
    }
    // Blocks cannot nest inside a paragraph (Hivebrite wraps its copy in a div).
    if (BLOCKS.has(name) && stack[stack.length - 1] === "p") out.push(`</${stack.pop()}>`);
    if (name === "li" && stack[stack.length - 1] === "li") out.push(`</${stack.pop()}>`);
    stack.push(name);
    out.push(`<${name}>`);
  }
  text(src.slice(last));
  while (stack.length) out.push(`</${stack.pop()}>`);
  return out
    .join("")
    .replace(/<(p|li|h3|h4|strong|em)>(\s|<br>)*<\/\1>/g, "")
    .replace(/<(p|li|h3|h4|strong|em)>(\s|<br>)*<\/\1>/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/<p> /g, "<p>")
    .replace(/ <\/p>/g, "</p>")
    .trim();
}

/** True when a stored description carries markup rather than plain text with newlines. */
export const isRichDescription = (s: string) => /<(p|br|ul|ol|li|strong|em|a|h[34])\b/i.test(s);

/** Plain text for cards, feeds, and calendar entries: tags dropped, block ends become spaces. */
export function descriptionToText(input: string | null): string {
  if (!input) return "";
  return decodeEntities(input.replace(/<\/(p|li|h3|h4)>|<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, " "))
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n[ \n]*/g, "\n")
    .trim();
}
