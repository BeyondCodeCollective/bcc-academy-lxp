import { isTurnstileEnforced, verifyTurnstileToken } from "./turnstile";

export const CAPTCHA_FAILED_ERROR =
  "We couldn't confirm you're human. Please try again.";

/**
 * A CAPTCHA is live only when Cloudflare Turnstile is configured (preferred, see
 * turnstile.ts) or hCaptcha is: hCaptcha is live only when BOTH the public site key (renders the widget) and
 * the secret (verifies the token here) are set. Either one unset = dark: no
 * verification, no behavior change.
 */
export function isCaptchaEnforced(): boolean {
  return isTurnstileEnforced() || !!process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY && !!process.env.HCAPTCHA_SECRET_KEY;
}

/**
 * Verify an hCaptcha token with hCaptcha's siteverify endpoint. Needed on the
 * Resend sign-in path because it mints links through the service-role admin
 * API, which Supabase Auth's own CAPTCHA check never sees.
 *
 * Tokens are single-use: after a successful call the token is spent, so the
 * caller must not hand the same token to Supabase afterwards.
 * Fails closed: a missing token, a network error or a non-success reply all
 * return false. Dark (returns true) when captcha is not enforced.
 */
export async function verifyCaptchaToken(token: string | undefined): Promise<boolean> {
  if (!isCaptchaEnforced()) return true;
  // Turnstile wins when both providers are configured; the widget does the same.
  if (isTurnstileEnforced()) return verifyTurnstileToken(token);
  if (!token) return false;
  try {
    const res = await fetch("https://api.hcaptcha.com/siteverify", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        secret: process.env.HCAPTCHA_SECRET_KEY as string,
        response: token,
        sitekey: process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY as string,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { success?: boolean };
    return body.success === true;
  } catch (err) {
    console.error("[hcaptcha] siteverify failed", err instanceof Error ? err.message : String(err));
    return false;
  }
}
