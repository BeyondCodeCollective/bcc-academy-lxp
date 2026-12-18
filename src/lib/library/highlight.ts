import "server-only";
import { codeToHtml } from "shiki";

const LANGS = new Set(["swift", "typescript", "javascript", "json", "html", "css", "python", "bash"]);

/**
 * Light-theme syntax highlighting, run on the server so no highlighter ships to the browser.
 * Returns null when it fails; the panel then shows the code as plain monospace.
 */
export async function highlightCode(code: string, language: string | null): Promise<string | null> {
  try {
    const lang = language && LANGS.has(language) ? language : "text";
    return await codeToHtml(code, { lang, theme: "github-light" });
  } catch (e) {
    console.error("library highlightCode failed", e instanceof Error ? e.message : e);
    return null;
  }
}
