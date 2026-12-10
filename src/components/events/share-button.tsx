"use client";

import { useState } from "react";
import { Check, ShareNetwork } from "@phosphor-icons/react";

export function ShareButton({ title }: { title: string }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    const url = window.location.href.split("#")[0];
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Share sheet dismissed or clipboard blocked: nothing to recover.
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={share}
        className="inline-flex h-11 items-center gap-2 rounded-lg bg-paper-tint px-4 text-sm font-semibold text-ink hover:bg-[color-mix(in_srgb,var(--ink)_14%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
      >
        {copied ? <Check size={18} weight="bold" aria-hidden="true" /> : <ShareNetwork size={18} weight="bold" aria-hidden="true" />}
        {copied ? "Link copied" : "Share event"}
      </button>
      <span role="status" className="sr-only">
        {copied ? "Link copied" : ""}
      </span>
    </>
  );
}
