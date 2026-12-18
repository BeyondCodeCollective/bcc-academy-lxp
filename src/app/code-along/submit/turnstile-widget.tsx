"use client";

import { useEffect, useRef } from "react";

type TurnstileApi = { render: (el: HTMLElement, o: { sitekey: string; callback: (t: string) => void; "expired-callback": () => void }) => string };

/** Renders the Cloudflare challenge only when a site key is set. With no key it renders nothing and the form still works. */
export function TurnstileWidget({ siteKey, onToken }: { siteKey: string; onToken: (t: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!siteKey || !ref.current) return;
    const el = ref.current;
    const draw = () => {
      const api = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
      if (api && !el.hasChildNodes()) api.render(el, { sitekey: siteKey, callback: onToken, "expired-callback": () => onToken("") });
    };
    if ((window as unknown as { turnstile?: unknown }).turnstile) return draw();
    let s = document.querySelector<HTMLScriptElement>("script[data-turnstile]");
    if (!s) {
      s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.dataset.turnstile = "1";
      document.head.appendChild(s);
    }
    s.addEventListener("load", draw);
    return () => s?.removeEventListener("load", draw);
  }, [siteKey, onToken]);
  if (!siteKey) return null;
  return <div ref={ref} className="mt-5" />;
}
