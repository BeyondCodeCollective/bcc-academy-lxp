"use client";

import { useState, useEffect } from "react";
import { sendLoginLink } from "@/app/login/actions";
import { createClient } from "@/lib/supabase/client";
import { readableTextOn } from "@/lib/color";
import { CAPTCHA_ERROR, useCaptcha } from "@/components/hcaptcha";

// DB-driven version of the camp signup form. Accent + linked track come from the
// landing_pages row, so one component serves every camp/landing page.
export function CampEmailForm({
  ink = "#1a1a1a",
  accent,
  trackSlug,
  registerHint,
}: {
  ink?: string;
  accent: string;
  trackSlug: string | null;
  registerHint?: string | null;
}) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "sent" | "error">("idle");
  const [error, setError] = useState("");
  // Shared-device guard: if someone is already signed in on this browser
  // (common at camps), surface it so a different family doesn't accidentally
  // sign up / land inside the previous person's account.
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const captcha = useCaptcha();

  // Land on the course OVERVIEW (schedule, weeks, one clear next action), not
  // week 1's content — this form is the platform's front door now that landing
  // pages absorbed /join.
  const portalPath = trackSlug ? `/dashboard/track/${trackSlug}` : "/dashboard";

  useEffect(() => {
    createClient()
      .auth.getUser()
      .then(({ data }) => setSessionEmail(data.user?.email ?? null))
      .catch(() => setSessionEmail(null));
  }, []);

  async function handleSwitchAccount() {
    await createClient().auth.signOut();
    setSessionEmail(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (status === "loading") return;
    setStatus("loading");
    setError("");

    const captchaToken = await captcha.getToken();
    if (captchaToken === null) {
      setStatus("error");
      setError(CAPTCHA_ERROR);
      return;
    }
    const result = await sendLoginLink({
      email: email.trim(),
      joinTrack: trackSlug ?? undefined,
      next: portalPath,
      captchaToken,
    });

    if (result.ok) {
      setStatus("sent");
    } else {
      setStatus("error");
      const msg = result.error.includes("invite list")
        ? (registerHint ??
            "We don't see your email yet. Make sure you've registered, then try again — it can take up to 24 hours to process.")
        : result.error;
      setError(msg);
    }
  }

  if (sessionEmail) {
    return (
      <div className="border-l-4 p-4" style={{ borderColor: accent, background: `${accent}10` }}>
        <p className="text-sm" style={{ color: `${ink}` }}>
          Signed in as <strong>{sessionEmail}</strong>
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <a
            href={portalPath}
            className="text-sm font-semibold"
            style={{
              padding: "11px 20px",
              background: accent,
              color: readableTextOn(accent),
              minHeight: "44px",
              display: "inline-flex",
              alignItems: "center",
            }}
          >
            Go to your portal →
          </a>
          <button
            type="button"
            onClick={handleSwitchAccount}
            className="text-xs font-medium underline"
            style={{ color: `${ink}b3`, background: "none", border: "none", cursor: "pointer", padding: 0 }}
          >
            Not you? Sign out &amp; use a different email
          </button>
        </div>
      </div>
    );
  }

  if (status === "sent") {
    return (
      <div>
        <p className="text-sm font-semibold" style={{ color: `${ink}` }}>
          Check your inbox
        </p>
        <p className="mt-1 text-sm leading-relaxed" style={{ color: `${ink}b3` }}>
          We sent a sign-in link to{" "}
          <span className="font-medium" style={{ color: `${ink}` }}>{email}</span>.
          {" "}Check spam if it doesn&apos;t arrive within a minute.
        </p>
        <button
          onClick={() => { setStatus("idle"); setEmail(""); setError(""); }}
          className="mt-3 text-xs transition-colors"
          style={{ color: `${ink}a6`, background: "none", border: "none", cursor: "pointer", padding: 0, textDecoration: "underline" }}
        >
          Use a different email
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="flex gap-2" style={{ flexWrap: "wrap" }}>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="your@email.com"
          required
          autoComplete="email"
          className="text-sm transition-all"
          style={{
            flex: "1 1 200px",
            padding: "11px 14px",
            border: "1px solid #d4d4d4",
            background: "#fff",
            color: `${ink}`,
            outline: "none",
            minHeight: "44px",
            fontSize: "15px",
          }}
          onFocus={(e) => { e.target.style.borderColor = accent; }}
          onBlur={(e) => { e.target.style.borderColor = "#d4d4d4"; }}
        />
        <button
          type="submit"
          disabled={status === "loading"}
          className="text-sm font-semibold transition-opacity"
          style={{
            padding: "11px 20px",
            background: accent,
            color: readableTextOn(accent),
            border: "none",
            cursor: status === "loading" ? "wait" : "pointer",
            minHeight: "44px",
            letterSpacing: "0.01em",
            opacity: status === "loading" ? 0.7 : 1,
            whiteSpace: "nowrap",
          }}
        >
          {status === "loading" ? "Sending…" : "Get your link →"}
        </button>
      </div>
      {error && (
        <p className="mt-2.5 text-xs leading-relaxed" style={{ color: "#b91c1c" }}>
          {error}
        </p>
      )}
      {captcha.widget && (
        <div className="mt-2.5" style={{ color: ink }}>
          {captcha.widget}
        </div>
      )}
    </form>
  );
}
