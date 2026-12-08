/** Longest track slug the API routes accept. Course slugs derived from long titles exceed 64. */
export const MAX_TRACK_SLUG_LENGTH = 128;

/** True for a well-formed track slug: lowercase letters, digits and hyphens, within the length cap. */
export function isValidTrackSlug(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= MAX_TRACK_SLUG_LENGTH &&
    /^[a-z0-9-]+$/.test(value)
  );
}
