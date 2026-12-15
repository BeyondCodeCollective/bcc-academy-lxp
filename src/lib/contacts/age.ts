/** True when the date of birth (YYYY-MM-DD) is under 18 today. Unparseable means unknown, so false. */
export function isUnder18(dob: string | null | undefined, now = new Date()): boolean {
  if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return false;
  const d = new Date(dob.slice(0, 10) + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return false;
  const cutoff = new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate()));
  return d > cutoff;
}
