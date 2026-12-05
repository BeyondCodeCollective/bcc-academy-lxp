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
