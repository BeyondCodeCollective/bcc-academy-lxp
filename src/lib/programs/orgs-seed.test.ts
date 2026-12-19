// Parity guard for step 1 of the partner front door (#1438): the orgs rows
// seeded by the migration must match the brand constants still in use. Step 2
// swaps those constants for lookups; until then this keeps the two from drifting.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { ORGS, ORG_LABELS } from "./org";
import { BRAND_ORIGINS, brandForHost } from "./brand";
import { emailBrandFor } from "@/lib/email-brand";
import { isAllowedFeedOrigin } from "@/lib/public-feed-cors";

const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261220000000_orgs_table.sql"), "utf8");

type Seed = { slug: string; name: string; kind: string; host: string; fromName: string; siteUrl: string; feedOrigins: string[] };

function seeds(): Seed[] {
  const block = sql.slice(sql.indexOf("insert into orgs"), sql.indexOf("on conflict (slug)"));
  const rows = [...block.matchAll(/\(\s*'(\w+)',\s*'([^']+)',\s*'(\w+)',\s*'\w+',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*array\[([^\]]*)\]\s*\)/g)];
  return rows.map((m) => ({
    slug: m[1], name: m[2], kind: m[3], host: m[4], fromName: m[5], siteUrl: m[6],
    feedOrigins: [...m[7].matchAll(/'([^']+)'/g)].map((o) => o[1]),
  }));
}

describe("orgs migration seed", () => {
  const rows = seeds();

  it("seeds exactly the owner orgs, in ORGS order", () => {
    expect(rows.map((r) => r.slug)).toEqual([...ORGS]);
    expect(rows.every((r) => r.kind === "owner")).toBe(true);
  });

  it.each([...ORGS])("%s matches the brand constants", (org) => {
    const row = rows.find((r) => r.slug === org)!;
    expect(row.name).toBe(ORG_LABELS[org]);
    expect(`https://${row.host}`).toBe(BRAND_ORIGINS[org]);
    expect(brandForHost(row.host, {})).toBe(org);
    const email = emailBrandFor(org);
    expect(row.fromName).toBe(email.fromName);
    expect(row.siteUrl).toBe(email.siteUrl);
    for (const o of row.feedOrigins) expect(isAllowedFeedOrigin(o, false)).toBe(true);
  });

  it("feed origins cover the whole CORS allowlist", () => {
    const all = rows.flatMap((r) => r.feedOrigins).sort();
    expect(all).toEqual([
      "https://wearebcc.org", "https://wearebgc.org",
      "https://www.wearebcc.org", "https://www.wearebgc.org",
    ].sort());
  });

  it("keeps programs.org_slug in sync and not null", () => {
    expect(sql).toMatch(/alter column org_slug set not null/);
    expect(sql).toMatch(/before insert or update of org on programs/);
  });
});
