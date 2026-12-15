"use client";

import { useCallback, useEffect, useRef } from "react";
import HCaptcha from "@hcaptcha/react-hcaptcha";

// Shipped dark: with no site key the hook renders nothing, getToken() returns
// undefined, and every sign-in call behaves exactly as before. Set the key in
// Vercel and redeploy BEFORE turning on Supabase Auth's CAPTCHA toggle, or the
// OTP sends start failing with "captcha verification process failed".
const SITE_KEY = process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY ?? "";
// Cloudflare Turnstile is preferred when its site key is set (invisible,
// interaction-only: the widget stays hidden unless Cloudflare needs a challenge).
// The server only enforces it when TURNSTILE_SECRET_KEY is set too.
const TURNSTILE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  execute: (id: string) => void;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let turnstileScript: Promise<void> | null = null;
function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  turnstileScript ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      turnstileScript = null;
      reject(new Error("turnstile script failed"));
    };
    document.head.appendChild(s);
  });
  return turnstileScript;
}

export const CAPTCHA_ERROR =
  "We couldn't confirm you're human. Please try again.";

/**
 * Invisible CAPTCHA (Turnstile, else hCaptcha) for the passwordless sign-in forms. Most people never see
 * it; suspicious traffic gets a challenge popup when they submit.
 *
 * Tokens are single-use, so the widget is reset after every getToken() and a
 * second submit (resend, different email) mints a fresh one.
 */
export function useCaptcha() {
  const ref = useRef<HCaptcha>(null);
  const tsBox = useRef<HTMLDivElement>(null);
  const tsId = useRef<string | null>(null);
  const tsPending = useRef<{ resolve: (t: string | null) => void } | null>(null);

  useEffect(() => {
    if (!TURNSTILE_KEY) return;
    let cancelled = false;
    loadTurnstile()
      .then(() => {
        if (cancelled || !tsBox.current || !window.turnstile) return;
        tsId.current = window.turnstile.render(tsBox.current, {
          sitekey: TURNSTILE_KEY,
          execution: "execute",
          appearance: "interaction-only",
          callback: (token: string) => tsPending.current?.resolve(token),
          "error-callback": () => tsPending.current?.resolve(null),
          "timeout-callback": () => tsPending.current?.resolve(null),
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (tsId.current) window.turnstile?.remove(tsId.current);
      tsId.current = null;
    };
  }, []);

  // Resolves to the token, undefined when CAPTCHA is off, or null when the
  // user closed the challenge or hCaptcha failed to load.
  const getToken = useCallback(async (): Promise<string | undefined | null> => {
    if (TURNSTILE_KEY) {
      if (!tsId.current || !window.turnstile) return null;
      const id = tsId.current;
      try {
        const token = await new Promise<string | null>((resolve) => {
          tsPending.current = { resolve };
          window.turnstile?.execute(id);
        });
        return token;
      } finally {
        tsPending.current = null;
        window.turnstile?.reset(id);
      }
    }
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

  const widget = TURNSTILE_KEY ? (
    <>
      <div ref={tsBox} />
      <p className="text-micro opacity-60">
        Protected by Cloudflare Turnstile. Its{" "}
        <a href="https://www.cloudflare.com/privacypolicy/" className="underline" target="_blank" rel="noreferrer">
          Privacy Policy
        </a>{" "}
        applies.
      </p>
    </>
  ) : SITE_KEY ? (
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
