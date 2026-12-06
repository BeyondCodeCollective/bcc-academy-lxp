"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";

const MESSAGES: Record<string, string> = {
  "no-access": "You do not have access to that page. Ask a platform owner if you need it.",
};

function Inner() {
  const notice = useSearchParams().get("notice");
  const text = notice ? MESSAGES[notice] : null;
  if (!text) return null;
  return (
    <p role="status" className="mx-auto w-full max-w-5xl rounded-lg border border-rule bg-paper-tint-soft px-4 py-3 text-sm text-ink">
      {text}
    </p>
  );
}

export function AdminNotice() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
