import { CentralLoginForm } from "@/components/central-login-form";
import { InviteLinkNotice } from "@/components/invite-link-notice";
import { SignIn } from "@phosphor-icons/react/dist/ssr";
import Image from "next/image";
import Link from "next/link";
import { getJoinablePrograms } from "@/lib/programs";
import { brandForHeaders, filterToBrandSlugs } from "@/lib/programs/brand";
import { getHostBrandSlugs } from "@/lib/programs/brand-server";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { siteMetaFor } from "@/lib/site-meta";
import { isGoogleSignInEnabled } from "@/lib/auth/google-sign-in";
import { BccAuthShell } from "@/components/auth/bcc-auth-shell";


export async function loginMetadata(): Promise<Metadata> {
  // BCC hosts are the wearebcc.org site, not BCC Academy.
  if (brandForHeaders(await headers()) === "bcc") return bccAuthMetadata("Sign in");
  const site = siteMetaFor(brandForHeaders(await headers())).siteName;
  return {
    title: `Sign In — ${site}`,
    description: `Sign in to your ${site} learning portal.`,
    openGraph: {
      title: `Sign In — ${site}`,
      description: `Sign in to your ${site} learning portal.`,
    },
  };
}

// Apex login page. Fully static — render input is just the in-memory
// program list. Legacy program subdomains (catalyst/atg/forge/forte
// .bccacademy.io) are redirected to "/" by proxy.ts before this page
// ever runs, so no headers() check is needed here.

export function bccAuthMetadata(title: string): Metadata {
  return { title: `${title} | Beyond Code Collective`, description: "Sign in or create your Beyond Code Collective account." };
}

export async function LoginView({ mode = "signin" }: { mode?: "signin" | "signup" }) {
  if (brandForHeaders(await headers()) === "bcc") {
    return (
      <BccAuthShell eyebrow="Beyond Code Collective">
        <InviteLinkNotice light />
        <CentralLoginForm skin="bcc" mode={mode} googleEnabled={isGoogleSignInEnabled()} />
      </BccAuthShell>
    );
  }
  const brandSlugs = await getHostBrandSlugs();
  return (
    <div className="h-[100dvh] flex">
      {/* Left panel */}
      <div className="w-full lg:w-1/2 h-full bg-black flex flex-col">
        <header className="flex items-center px-8 md:px-12 py-6 md:py-8">
          <Link href="/" className="font-display text-2xl font-bold text-white uppercase tracking-tight leading-none">
            BCC <span className="text-electric-green">[</span>Academy<span className="text-electric-green">]</span>
          </Link>
        </header>

        <div className="flex-1 flex items-start pt-10 sm:items-center sm:pt-0 px-8 md:px-12 lg:px-16 pb-6">
          <div className="w-full max-w-xl">
            <div className="text-white mb-4 md:mb-6">
              <SignIn size={48} weight="bold" />
            </div>
            <p className="text-electric-green text-xs font-mono uppercase tracking-[0.3em] mb-3">
              [ Student Portal ]
            </p>

            <InviteLinkNotice />

            <CentralLoginForm
              googleEnabled={isGoogleSignInEnabled()}
              programs={filterToBrandSlugs(getJoinablePrograms(), brandSlugs)
                .filter((p) => p.tracks.length > 0)
                .map((p) => ({
                  slug: p.slug,
                  name: p.name,
                  // Invite-only programs (Forte) dead-end on bare /join/<slug>,
                  // so route the CTA straight to /join/<slug>?track=<first track>.
                  // Programs without an invite gate (Catalyst) keep the bare URL.
                  defaultTrack:
                    p.requireInviteLink === true && p.tracks[0]
                      ? p.tracks[0].slug
                      : null,
                }))}
            />
          </div>
        </div>
      </div>

      {/* Right panel — brand photo */}
      <div className="hidden lg:block relative w-1/2 h-full border-l border-white/10 overflow-hidden">
        <Image
          src="/images/bcc/brand/quiz-hero-2.jpg"
          alt=""
          fill
          priority
          sizes="50vw"
          className="object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-transparent" />
      </div>

    </div>
  );
}
