/** Owning organizations a program can be tagged with (programs.org). */
export const ORGS = ["bcc", "bgc"] as const;
export type Org = (typeof ORGS)[number];

export const ORG_LABELS: Record<Org, string> = {
  bcc: "Beyond Code Collective",
  bgc: "Black Girls Code",
};

export function isOrg(value: unknown): value is Org {
  return typeof value === "string" && (ORGS as readonly string[]).includes(value);
}

/** Group program picker options by owning org, in ORGS order. Nothing is hidden. */
export function groupProgramsByOrg<T extends { org: Org }>(items: T[]): { org: Org; label: string; items: T[] }[] {
  return ORGS.map((org) => ({ org, label: ORG_LABELS[org], items: items.filter((i) => i.org === org) })).filter((g) => g.items.length > 0);
}
