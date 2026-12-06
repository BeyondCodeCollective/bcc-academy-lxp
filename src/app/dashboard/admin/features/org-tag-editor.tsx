"use client";

import { useState, useTransition } from "react";
import { updateProgramOrgAction } from "../organizations/actions";
import { ORGS, ORG_LABELS, type Org } from "@/lib/programs/org";
import { fieldInput } from "@/components/ui";

type Row = { slug: string; name: string; org: Org };

/**
 * Which organization owns each program. Drives the programs each learn.*
 * entrance lists. Read-only unless the viewer is master.
 */
export function OrgTagEditor({ programs, canEdit }: { programs: Row[]; canEdit: boolean }) {
  const [orgs, setOrgs] = useState<Record<string, Org>>(
    Object.fromEntries(programs.map((p) => [p.slug, p.org])),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (programs.length === 0) return null;

  function change(slug: string, next: Org) {
    const prev = orgs[slug];
    setOrgs((o) => ({ ...o, [slug]: next }));
    setError(null);
    startTransition(async () => {
      const res = await updateProgramOrgAction(slug, next).catch(() => ({
        success: false,
        error: "Failed to save the organization tag.",
      }));
      if (!res.success) {
        setOrgs((o) => ({ ...o, [slug]: prev }));
        setError(res.error ?? "Failed to save.");
      }
    });
  }

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-soft">Organization</h2>
      <p className="text-sm text-ink-soft">
        Which organization each program belongs to.{" "}
        {canEdit ? "Each learn.* entrance lists only its own programs." : "Only the platform owner can change this."}
      </p>
      <ul className="divide-y divide-rule rounded-lg border border-rule">
        {programs.map((p) => (
          <li key={p.slug} className="flex items-center justify-between gap-4 p-3">
            <span className="min-w-0 truncate text-sm font-medium text-ink">{p.name}</span>
            {canEdit ? (
              <select
                aria-label={`Organization for ${p.name}`}
                value={orgs[p.slug]}
                disabled={pending}
                onChange={(e) => change(p.slug, e.target.value as Org)}
                className={`${fieldInput} w-auto`}
              >
                {ORGS.map((o) => (
                  <option key={o} value={o}>
                    {ORG_LABELS[o]}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-sm text-ink-soft">{ORG_LABELS[orgs[p.slug]]}</span>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </section>
  );
}
