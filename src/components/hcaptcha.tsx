"use client";

import { useCallback, useRef } from "react";
import HCaptcha from "@hcaptcha/react-hcaptcha";

// Shipped dark: with no site key the hook renders nothing, getToken() returns
// undefined, and every sign-in call behaves exactly as before. Set the key in
// Vercel and redeploy BEFORE turning on Supabase Auth's CAPTCHA toggle, or the
// OTP sends start failing with "captcha verification process failed".
const SITE_KEY = process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY ?? "";

export const CAPTCHA_ERROR =
  "We couldn't confirm you're human. Please try again.";

/**
 * Invisible hCaptcha for the passwordless sign-in forms. Most people never see
 * it; suspicious traffic gets a challenge popup when they submit.
 *
 * Tokens are single-use, so the widget is reset after every getToken() and a
 * second submit (resend, different email) mints a fresh one.
 */
export function useCaptcha() {
  const ref = useRef<HCaptcha>(null);

  // Resolves to the token, undefined when CAPTCHA is off, or null when the
  // user closed the challenge or hCaptcha failed to load.
  const getToken = useCallback(async (): Promise<string | undefined | null> => {
    if (!SITE_KEY) return undefined;
    if (!ref.current) return null;
    try {
      const { response } = await ref.current.execute({ async: true });
      return response;
    } catch {
      return null;
    } finally {
      ref.current?.resetCaptcha();
    }
  }, []);

  const widget = SITE_KEY ? (
    <>
      <HCaptcha ref={ref} sitekey={SITE_KEY} size="invisible" />
      {/* hCaptcha's terms require this notice when the widget is invisible. */}
      <p className="text-micro opacity-60">
        Protected by hCaptcha. Its{" "}
        <a href="https://www.hcaptcha.com/privacy" className="underline" target="_blank" rel="noreferrer">
          Privacy Policy
        </a>{" "}
        and{" "}
        <a href="https://www.hcaptcha.com/terms" className="underline" target="_blank" rel="noreferrer">
          Terms
        </a>{" "}
        apply.
      </p>
    </>
  ) : null;

  return { getToken, widget };
}
