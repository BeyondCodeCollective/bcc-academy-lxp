// Pure helpers for the BCC session layout. They only reshape text the session
// already has; nothing here reads or writes the database.

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'");

export const plainText = (html: string) => decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

/** Items of the first bulleted or numbered list in a description, as plain text. */
export function takeawaysFromHtml(html: string | null | undefined): string[] {
  if (!html) return [];
  const list = html.match(/<(ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/i);
  if (!list) return [];
  return [...list[2].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => plainText(m[1])).filter(Boolean);
}

/** The description with its first list removed, the list `takeawaysFromHtml` reads. */
export function withoutFirstList(html: string | null | undefined): string {
  if (!html) return "";
  return html.replace(/<(ul|ol)\b[^>]*>[\s\S]*?<\/\1>/i, "").trim();
}

/** First sentence of the first paragraph, cut to `max` characters on a word boundary. */
export function oneLine(html: string | null | undefined, max = 110): string {
  if (!html) return "";
  const withoutLists = html.replace(/<(ul|ol)\b[\s\S]*?<\/\1>/gi, " ");
  const text = plainText(withoutLists.split(/<\/p>|<br\s*\/?>/i)[0] ?? "");
  if (!text) return "";
  const sentence = text.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? text;
  if (sentence.length <= max) return sentence;
  const cut = sentence.slice(0, max).replace(/\s+\S*$/, "");
  return `${cut}…`;
}

/** "Jahiarra Mitchell" becomes "JM". */
export function initials(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
