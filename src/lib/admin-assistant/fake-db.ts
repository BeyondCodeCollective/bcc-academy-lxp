import type { SupabaseClient } from "@supabase/supabase-js";

// In-memory stand-in for the Supabase client, for unit tests only. It runs
// the filters the assistant tools use (in, eq, gte, lt, is, not, order,
// range, limit) against plain arrays. ilike and or are accepted and ignored:
// the tools re-filter in JS.

type Row = Record<string, unknown>;
export type FakeTables = Record<string, Row[]>;

class Query implements PromiseLike<{ data: Row[]; error: null }> {
  private preds: ((r: Row) => boolean)[] = [];
  private lo = 0;
  private hi = Infinity;
  private sort: { col: string; asc: boolean } | null = null;
  constructor(private rows: Row[]) {}
  select() { return this; }
  in(col: string, vals: unknown[]) { this.preds.push((r) => vals.includes(r[col])); return this; }
  eq(col: string, v: unknown) { this.preds.push((r) => r[col] === v); return this; }
  gte(col: string, v: string) { this.preds.push((r) => r[col] != null && String(r[col]) >= v); return this; }
  lt(col: string, v: string) { this.preds.push((r) => r[col] != null && String(r[col]) < v); return this; }
  is(col: string, v: null) { this.preds.push((r) => (r[col] ?? null) === v); return this; }
  not(col: string, _op: string, v: null) { this.preds.push((r) => (r[col] ?? null) !== v); return this; }
  ilike() { return this; }
  or() { return this; }
  order(col: string, o?: { ascending?: boolean }) { this.sort = { col, asc: o?.ascending !== false }; return this; }
  range(from: number, to: number) { this.lo = from; this.hi = to; return this; }
  limit(n: number) { this.hi = this.lo + n - 1; return this; }
  private run() {
    let out = this.rows.filter((r) => this.preds.every((p) => p(r)));
    if (this.sort) {
      const { col, asc } = this.sort;
      out = [...out].sort((a, b) => (String(a[col] ?? "") < String(b[col] ?? "") ? -1 : 1) * (asc ? 1 : -1));
    }
    return { data: out.slice(this.lo, this.hi === Infinity ? undefined : this.hi + 1), error: null as null };
  }
  then<A, B>(ok?: ((v: { data: Row[]; error: null }) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return Promise.resolve(this.run()).then(ok, bad);
  }
}

export function fakeSvc(tables: FakeTables, authUsers: Record<string, Row> = {}): SupabaseClient {
  return {
    from: (t: string) => new Query(tables[t] ?? []),
    auth: { admin: { getUserById: async (id: string) => ({ data: { user: authUsers[id] ?? null }, error: null }) } },
  } as unknown as SupabaseClient;
}
