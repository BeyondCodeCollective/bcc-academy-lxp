"use client";

import { useState } from "react";
import { Copy, Check } from "@phosphor-icons/react";
import { useOrigin } from "@/lib/use-origin";

/** Copies a link built from the host the admin is on; the icon confirms for a beat. */
export function CopyLinkButton({ path, title = "Copy link" }: { path: string; title?: string }) {
  const [copied, setCopied] = useState(false);
  const origin = useOrigin();
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(`${origin}${path}`);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // Clipboard can be unavailable in non-secure contexts; nothing to do.
        }
      }}
      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-soft transition-colors hover:bg-paper-tint hover:text-ink"
    >
      {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
    </button>
  );
}
