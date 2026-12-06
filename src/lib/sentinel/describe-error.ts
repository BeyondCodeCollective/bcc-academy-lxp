// Turns a failed Sentinel run into a message that says what to check.
// Node's fetch throws a bare "fetch failed" and hides the real reason (DNS,
// refused connection, bad URL) in `cause`, so surface that and name the
// likely culprit instead of a one-word error.
export function describeSentinelError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = (err as { cause?: unknown }).cause;
  const detail =
    cause instanceof Error
      ? ((cause as { code?: string }).code ?? cause.message)
      : typeof cause === "string"
        ? cause
        : null;
  if (err.message === "fetch failed") {
    return `Could not reach Supabase${detail ? ` (${detail})` : ""}. Check NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and the network, then reload.`;
  }
  return err.message;
}
