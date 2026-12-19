"use client";

import { useEffect, useState } from "react";
import { Check } from "@phosphor-icons/react";
import { sendLoginLink, verifyLoginCode } from "@/app/login/actions";
import { CAPTCHA_ERROR, useCaptcha } from "@/components/hcaptcha";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { GOOGLE_SIGN_IN_ERROR } from "@/lib/auth/google-sign-in";

// Strip a ?error=… from the URL without a navigation, so the failure banner
// (a sibling component reading the query param) disappears the moment the user
// takes a recovery action. Otherwise "That link didn't work" stays pinned above
// the "Check your email" confirmation — reads as broken when it worked.
function clearErrorParam() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has("error")) return;
  url.searchParams.delete("error");
  window.history.replaceState(null, "", url.pathname + url.search);
}

export function CentralLoginForm({
  programs = [],
  compact = false,
  skin,
  mode = "signin",
  googleEnabled = false,
}: {
  /**
   * Programs to surface on the "No account found" CTA list. `defaultTrack`
   * is the slug to append as `?track=<slug>` for invite-only programs
   * (Forte's `/join/forte` shows a dead-end "invite required" message
   * without it). For programs that accept bare `/join/<slug>`, leave it null.
   */
  programs?: { slug: string; name: string; defaultTrack: string | null }[];
  /**
   * Compact rendering for embedding inline (e.g. the homepage "I'm a student"
   * card): no oversized heading, card-sized dark inputs, no autofocus. The full
   * /login page leaves this false and renders unchanged.
   */
  compact?: boolean;
  /**
   * "bcc" renders the light wearebcc.org look used inside BccAuthShell (BCC hosts).
   * Unset keeps the original dark BCC Academy look for every other host.
   */
  skin?: "bcc";
  /** BCC skin only: wording for the heading. Same passwordless flow either way. */
  mode?: "signin" | "signup";
  /** Show "Continue with Google" above the email option. Set by the server from GOOGLE_SIGN_IN_ENABLED. */
  googleEnabled?: boolean;
}) {
  const bcc = skin === "bcc";
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [noAccount, setNoAccount] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [googleError, setGoogleError] = useState("");
  const captcha = useCaptcha();

  useEffect(() => {
    // Callback sends ?error=google when consent was cancelled, blocked or failed.
    if (new URLSearchParams(window.location.search).get("error") !== "google") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the URL after mount
    setGoogleError(GOOGLE_SIGN_IN_ERROR);
    clearErrorParam();
  }, []);

  const notEnrolled =
    noAccount ||
    (typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("status") === "not-enrolled");

  const isValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const isDemoMode =
    process.env.NODE_ENV === "development" &&
    !process.env.NEXT_PUBLIC_SUPABASE_URL;

  const headingCls = bcc
    ? "font-display text-3xl font-black text-ink sm:text-5xl"
    : compact
    ? "font-display text-lg font-bold text-white uppercase mb-1"
    : "font-display text-3xl md:text-5xl text-white mb-3 md:mb-4 leading-[0.9] uppercase font-bold";
  const subCls = bcc
    ? "mt-3 text-base text-ink-soft sm:text-lg"
    : compact
    ? "text-sm text-neutral-300"
    : "text-base md:text-lg text-white/70 leading-relaxed";

  const inputCls = bcc
    ? "w-full border border-ink bg-white px-4 py-3 text-lg text-ink placeholder:text-ink-faint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
    : "";
  const ctaCls = (on: boolean) =>
    `min-h-11 w-full font-mono text-sm font-bold uppercase tracking-[0.06em] px-6 py-3 ${
      on
        ? "bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
        : "cursor-not-allowed bg-black/10 text-ink-faint"
    }`;
  const linkBtn = bcc
    ? "text-sm text-ink-soft underline underline-offset-2 hover:text-ink"
    : "text-sm text-white/40 hover:text-white transition-colors";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    // The user is recovering — drop any stale ?error banner so the "check your
    // email" confirmation isn't stacked under a "that link failed" message.
    clearErrorParam();

    const trimmedEmail = email.trim().toLowerCase();

    if (isDemoMode) {
      await fetch("/api/dev-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmedEmail }),
      });
      window.location.href = "/dashboard";
      return;
    }

    // Single server-action round-trip handles the entire flow:
    //   - branded Resend send when configured, or
    //   - server-side Supabase OTP fallback.
    // Previously the client did three RTTs (account-exists → action →
    // direct supabase.signInWithOtp), which stalled iCloud/Bahamas
    // users on "Sending…" for 5–10s. Now: one short hop to Vercel,
    // server-to-server to Supabase, done.
    const next = new URLSearchParams(window.location.search).get("next") ?? undefined;
    const captchaToken = await captcha.getToken();
    if (captchaToken === null) {
      setError(CAPTCHA_ERROR);
      setLoading(false);
      return;
    }
    const result = await sendLoginLink({ email: trimmedEmail, next, captchaToken });

    if (result.ok) {
      setSent(true);
      setLoading(false);
      return;
    }

    setError(result.error);
    setLoading(false);
  }

  async function handleVerifyCode(e: React.FormEvent) {
    e.preventDefault();
    setVerifying(true);
    setCodeError("");
    const next =
      new URLSearchParams(window.location.search).get("next") ?? undefined;
    try {
      const res = await verifyLoginCode({ email: email.trim().toLowerCase(), code, next });
      if (res.ok) {
        // Full navigation, not router.push — the session cookies set by the
        // action must ride along on the callback request.
        window.location.href = res.redirectTo;
        return;
      }
      setCodeError(res.error);
    } catch {
      setCodeError("Something went wrong. Please try again.");
    }
    setVerifying(false);
  }

  if (sent) {
    return (
      <div className={compact ? "space-y-3" : "space-y-6"}>
        <div>
          <h1 className={headingCls}>Check your email.</h1>
          <p className={subCls}>
            We sent a sign-in link to <span className={bcc ? "font-semibold text-ink break-all" : "text-white"}>{email}</span>.
            Click it, or enter the code from the email here:
          </p>
        </div>
        <form onSubmit={handleVerifyCode} className="space-y-3">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={10}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            placeholder="00000000"
            aria-label="Sign-in code"
            className={bcc
              ? `${inputCls} max-w-[260px] text-center tracking-[0.3em]`
              : "w-full max-w-[260px] bg-white text-black placeholder-gray-400 px-5 py-3 text-lg tracking-[0.3em] text-center focus:outline-none focus:ring-2 focus:ring-electric-green border-0"}
          />
          {codeError && (
            <p role="alert" className={`text-sm ${bcc ? "text-red-700" : "text-red-400"}`}>{codeError}</p>
          )}
          <button
            type="submit"
            disabled={verifying || code.length < 6}
            className={bcc
              ? `${ctaCls(code.length >= 6)} block max-w-[260px]`
              : `block w-full max-w-[260px] py-3 text-sm font-bold uppercase tracking-wider transition-all ${
                  code.length >= 6
                    ? "bg-electric-green text-true-black hover:brightness-110"
                    : "bg-white/10 text-white/30 cursor-not-allowed"
                }`}
          >
            {verifying ? "Signing in..." : "Sign in with code"}
          </button>
        </form>
        <button
          onClick={() => { setSent(false); setEmail(""); setCode(""); setCodeError(""); }}
          className={linkBtn}
        >
          Use a different email
        </button>
      </div>
    );
  }

  if (notEnrolled) {
    return (
      <div className={compact ? "space-y-4" : "space-y-6"}>
        <div>
          <h1 className={headingCls}>No account found.</h1>
          <p className={subCls}>
            {bcc
              ? "We couldn't find an account for that email. Try another address, or use the invite link from your instructor."
              : "If you have an invite link from your instructor, use that to sign up."}
          </p>
        </div>

        {programs.length > 0 && (
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-white/40 mb-3">
              Or join a program
            </p>
            <div className="space-y-2">
              {programs.map((p) => (
                <a
                  key={p.slug}
                  href={p.defaultTrack ? `/join/${p.slug}?track=${p.defaultTrack}` : `/join/${p.slug}`}
                  className="flex w-full items-center justify-between rounded bg-white/5 px-4 py-3 text-sm text-white/80 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <span className="font-medium">{p.name}</span>
                  <span className="text-white/40">&rarr;</span>
                </a>
              ))}
            </div>
          </div>
        )}

        <div>
          <button
            onClick={() => {
              setNoAccount(false);
              setEmail("");
              window.history.replaceState(null, "", "/login");
            }}
            className={linkBtn}
          >
            Try a different email
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={compact ? "space-y-3" : "space-y-6 md:space-y-8"}>
      {!compact && (
        <div>
          <h1 className={headingCls}>{bcc && mode === "signup" ? "Create your account." : "Sign in."}</h1>
          <p className={subCls}>
            {bcc
              ? "Enter your email and we'll send you a link. New here? That same link creates your account."
              : "Enter your email and we\u2019ll send you a sign-in link."}
          </p>
        </div>
      )}
      {googleEnabled && !compact && (
        <div className="space-y-3">
          <GoogleSignInButton skin={skin} onError={setGoogleError} />
          {googleError && <p role="alert" className={`text-sm ${bcc ? "text-red-700" : "text-red-400"}`}>{googleError}</p>}
          <p className={bcc ? "text-sm text-ink-faint" : "text-xs uppercase tracking-wider text-white/40"}>
            Or use your email
          </p>
        </div>
      )}
      <form onSubmit={handleSubmit} className={compact ? "space-y-3" : "space-y-4 md:space-y-5"}>
      <div className="relative">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="your@email.com"
          aria-label="Email address"
          required
          autoComplete="email"
          autoFocus={!compact}
          className={
            bcc
              ? inputCls
              : compact
              ? "w-full border border-electric-green/70 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-neutral-500 focus:border-electric-green focus:outline-none"
              : "w-full bg-white text-black placeholder-gray-400 px-5 py-4 text-lg focus:outline-none focus:ring-2 focus:ring-electric-green border-0"
          }
        />
        {isValid && (
          <div className={`absolute right-4 top-1/2 -translate-y-1/2 ${bcc ? "text-[var(--primary)]" : compact ? "text-electric-green" : "text-black"}`}>
            <Check size={compact ? 18 : 24} weight="bold" />
          </div>
        )}
      </div>

      {error && <p role="alert" className={`text-sm ${bcc ? "text-red-700" : "text-red-400"}`}>{error}</p>}

      <button
        type="submit"
        disabled={loading || !isValid}
        data-bcc-cta={bcc ? "" : undefined}
        className={bcc ? ctaCls(isValid && !loading) : `w-full font-bold transition-all uppercase tracking-wider ${
          compact ? "py-3 text-sm" : "py-4 text-lg"
        } ${
          isValid
            ? "bg-electric-green text-true-black hover:brightness-110"
            : "bg-white/10 text-white/30 cursor-not-allowed"
        }`}
      >
        {loading ? "Sending..." : bcc ? "Email me a link" : compact ? "Sign in" : "Let's Go →"}
      </button>

      <p className={bcc ? "text-sm text-ink-faint" : `text-white/40 uppercase tracking-wider ${compact ? "text-micro" : "text-xs"}`}>
          {bcc ? "No password to remember." : "No password needed — we\u2019ll email you a link."}
        </p>
        {captcha.widget}
      </form>
    </div>
  );
}
