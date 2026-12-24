/**
 * Case-insensitive lookups by email, matching that address and no other.
 *
 * `ilike` reads `_` and `%` as wildcards, and PostgREST also reads `*` as one,
 * with no way to escape it. So the pattern only narrows the query: pass the
 * rows it returns (with `email` selected) through `sameEmail`, without
 * `.limit(1)`, which could return someone else's row instead of this one.
 */
export function emailPattern(email: string): string {
  return email.replace(/[\\%_]/g, "\\$&");
}

export function sameEmail<T extends { email?: unknown }>(rows: T[] | null | undefined, email: string): T[] {
  const wanted = email.toLowerCase();
  return (rows ?? []).filter((r) => typeof r.email === "string" && r.email.toLowerCase() === wanted);
}
