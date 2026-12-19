"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { safeNextPath } from "@/lib/auth/next-path";
import { SIGN_IN, SIGN_UP } from "@/lib/bcc-site-nav";

/** The page to come back to after sign in or sign up: the current events or library page, else none. */
export function useSignInNext(): string | null {
  return safeNextPath(usePathname());
}

export const withNext = (href: string, next: string | null) => (next ? `${href}?next=${encodeURIComponent(next)}` : href);

// Sign in and Sign up bring people back to the page they came from (next=), never a generic home.
export function BccAuthLinks() {
  const next = useSignInNext();
  return (
    <>
      <Link href={withNext(SIGN_IN.href, next)} className="bcc-hdr-signin font-mono">
        {SIGN_IN.label}
      </Link>
      <Link href={withNext(SIGN_UP.href, next)} data-bcc-cta className="bcc-hdr-cta">
        {SIGN_UP.label}
      </Link>
    </>
  );
}
