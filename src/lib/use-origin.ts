"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * The origin the admin is browsing from (`https://host`), so copied links work
 * on previews and local as well as production. Empty on the server render, which
 * keeps hydration clean; callers show the bare path until the client takes over.
 */
export function useOrigin(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.location.origin,
    () => "",
  );
}
