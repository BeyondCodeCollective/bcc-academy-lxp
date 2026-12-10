"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { buttonClass } from "@/components/ui";

/** Archive or Restore one row. Reversible, so no confirm step. `action` is a
 *  server action bound to the row (archive = true hides it). */
export function ArchiveToggle({
  archived,
  action,
}: {
  archived: boolean;
  action: (archived: boolean) => Promise<{ success: boolean; error?: string }>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await action(!archived);
            if (res.success) {
              setError(null);
              router.refresh();
            } else setError(res.error ?? "Could not update.");
          })
        }
        className={buttonClass("ghost", "sm")}
      >
        {pending ? "Saving…" : archived ? "Restore" : "Archive"}
      </button>
      {error && <span className="text-micro text-red-600">{error}</span>}
    </span>
  );
}
