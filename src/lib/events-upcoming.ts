/** Whether an event still belongs in an "Upcoming dates" list. Date-to-be-announced events always do. */
export function isUpcoming(e: { starts_at: string; ends_at: string | null }, dateTbc: boolean, now: number = Date.now()): boolean {
  if (dateTbc) return true;
  return new Date(e.ends_at ?? e.starts_at).getTime() >= now;
}
