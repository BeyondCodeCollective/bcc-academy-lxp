/**
 * Cloudflare Turnstile is live only when BOTH the public site key (renders the
 * widget) and the secret (verifies the token on the server) are set. Either
 * one unset = dark: no widget, no check, forms behave as before.
 */
export function isTurnstileEnforced(): boolean {
  return !!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !!process.env.TURNSTILE_SECRET_KEY;
}

/**
 * Verify a Turnstile token with Cloudflare's siteverify endpoint. Tokens are
 * single-use and expire after five minutes. Fails closed: a missing token, a
 * network error or a non-success reply all return false. Dark (returns true)
 * when Turnstile is not enforced. The secret is only sent to Cloudflare and
 * never logged or returned.
 */
export async function verifyTurnstileToken(token: string | undefined): Promise<boolean> {
  if (!isTurnstileEnforced()) return true;
  if (!token) return false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        secret: process.env.TURNSTILE_SECRET_KEY as string,
        response: token,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { success?: boolean };
    return body.success === true;
  } catch (err) {
    console.error("[turnstile] siteverify failed", err instanceof Error ? err.message : String(err));
    return false;
  }
}
