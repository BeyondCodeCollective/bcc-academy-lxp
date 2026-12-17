// Pure helpers for Code Along steps: checklist parsing, tick state, unlock rule. No I/O, so the
// rules that decide when "Next step" unlocks are unit-tested (steps.test.ts) and shared by the
// server actions and the step panel.

/** A checklist from the database: only non-empty strings survive. */
export function cleanChecklist(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => (typeof x === "string" && x.trim() ? [x.trim()] : []));
}

/** Ticked indexes: whole numbers inside the checklist, unique, sorted. Anything else is dropped. */
export function normalizeChecked(raw: unknown, length: number): number[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<number>();
  for (const x of raw) if (Number.isInteger(x) && x >= 0 && x < length) set.add(x as number);
  return [...set].sort((a, b) => a - b);
}

export function toggleChecked(checked: number[], index: number, on: boolean, length: number): number[] {
  const set = new Set(normalizeChecked(checked, length));
  if (index >= 0 && index < length) { if (on) set.add(index); else set.delete(index); }
  return [...set].sort((a, b) => a - b);
}

/** Next step is locked until every checkbox is ticked. A step with no checklist is never locked. */
export function allChecked(length: number, checked: number[]): boolean {
  return normalizeChecked(checked, length).length === length;
}

/** The step to show first: the earliest one not done, or the last when all are done. */
export function firstOpenIndex(steps: { id: string }[], doneIds: Set<string>): number {
  const i = steps.findIndex((s) => !doneIds.has(s.id));
  return i === -1 ? Math.max(steps.length - 1, 0) : i;
}

/** 83 becomes "1:23". */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Code zips are admin-entered; only ever link web URLs. */
export function safeCodeUrl(url: unknown): string | null {
  return typeof url === "string" && /^https:\/\//i.test(url) ? url : null;
}
