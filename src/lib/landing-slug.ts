/**
 * Landing page slugs end up in public URLs (/bcc/<slug>, /<program>/<slug>),
 * so they must already be a plain path segment. toSlug() coerces anything into
 * that shape, which is how a pasted full URL became a page slug. This checks
 * the raw input instead and says what is wrong.
 */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function validateLandingSlug(raw: string): { ok: true; slug: string } | { ok: false; error: string } {
  const slug = raw.trim();
  if (!slug) return { ok: false, error: "A valid slug is required." };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(slug) || slug.includes("/") || slug.includes(".")) {
    return { ok: false, error: "The slug is the last part of the page address, not a URL. Use letters, digits and hyphens." };
  }
  if (!SLUG_RE.test(slug)) {
    return { ok: false, error: "Slug can use lowercase letters, digits and hyphens only, for example summer-2027." };
  }
  return { ok: true, slug };
}
