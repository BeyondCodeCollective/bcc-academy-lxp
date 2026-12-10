/** A failed read, tagged with the table so Platform health can name it. */
export class SentinelReadError extends Error {
  constructor(readonly table: string, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "SentinelReadError";
  }
}

// Turns a failed Sentinel run into a message that says what to check.
// Node's fetch throws a bare "fetch failed" and hides the real reason (DNS,
// refused connection, bad URL) in `cause`, so surface that and name the
// likely culprit instead of a one-word error.
export function describeSentinelError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  // A read that failed inside a check names its table first.
  if (err instanceof SentinelReadError) {
    const inner = describeSentinelError(
      err.cause instanceof Error ? err.cause : new Error(err.message),
    );
    return `Reading "${err.table}" failed: ${inner}`;
  }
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
