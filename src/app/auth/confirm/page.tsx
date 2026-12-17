import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { brandForHeaders } from "@/lib/programs/brand";
import { siteMetaFor } from "@/lib/site-meta";
import { SignIn } from "@phosphor-icons/react/dist/ssr";
import { BccAuthShell } from "@/components/auth/bcc-auth-shell";

export async function generateMetadata() {
  const brand = brandForHeaders(await headers());
  if (brand === "bcc") return { title: "Signing you in | Beyond Code Collective" };
  return { title: `Sign In — ${siteMetaFor(brand).siteName}` };
}

// Interstitial between the sign-in email and /auth/callback. Email security
// scanners (Outlook Safe Links, Barracuda, Mimecast) open every emailed link
// server-side, and a bare GET to /auth/callback consumes the one-time
// token_hash before the student's browser ever loads it — the student then
// sees "session expired" on every attempt (first hit: a GSU student whose
// mailbox is Outlook-backed). Scanners fetch HTML but don't run scripts or
// submit forms, so this page holds the token and only a real browser
// continues: the inline script auto-submits instantly (no perceived extra
// step), and the button covers JS-disabled browsers.
export default async function ConfirmSignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  if (!params.token_hash) redirect("/login");

  const fields = Object.entries(params).filter(
    (e): e is [string, string] => typeof e[1] === "string",
  );

  const script = (
    <script
      nonce={nonce}
      // Real browsers run this and continue instantly; link scanners
      // fetch the HTML and stop, so the one-time token survives.
      dangerouslySetInnerHTML={{ __html: "document.getElementById('confirm-form').submit();" }}
    />
  );

  if (brandForHeaders(await headers()) === "bcc") {
    return (
      <BccAuthShell eyebrow="Beyond Code Collective">
        <h1 className="font-display text-3xl font-black text-ink sm:text-5xl">Signing you in.</h1>
        <form id="confirm-form" action="/auth/callback" method="GET" className="mt-6">
          {fields.map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <button
            type="submit"
            data-bcc-cta
            className="inline-flex min-h-11 items-center bg-[var(--primary)] px-6 py-3 font-mono text-sm font-bold uppercase tracking-[0.06em] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
          >
            Continue
          </button>
        </form>
        <p className="mt-4 text-sm text-ink-faint">If nothing happens, press Continue.</p>
        {script}
      </BccAuthShell>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-black flex items-center justify-center px-8">
      <div className="w-full max-w-md text-center">
        <div className="text-white mb-6 flex justify-center">
          <SignIn size={48} weight="bold" />
        </div>
        <p className="text-electric-green text-xs font-mono uppercase tracking-[0.3em] mb-6">
          [ Signing you in ]
        </p>
        <form id="confirm-form" action="/auth/callback" method="GET">
          {fields.map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <button
            type="submit"
            className="inline-flex items-center justify-center bg-electric-green text-black font-display font-bold uppercase tracking-tight px-8 py-4 hover:opacity-90 transition-opacity"
          >
            Continue to sign in
          </button>
        </form>
        <p className="text-white/50 text-sm mt-6">
          If nothing happens, tap the button above.
        </p>
        <script
          nonce={nonce}
          // Real browsers run this and continue instantly; link scanners
          // fetch the HTML and stop, so the one-time token survives.
          dangerouslySetInnerHTML={{
            __html: "document.getElementById('confirm-form').submit();",
          }}
        />
      </div>
    </div>
  );
}
