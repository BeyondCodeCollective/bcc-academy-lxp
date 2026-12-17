import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { LoginView, bccAuthMetadata, loginMetadata } from "@/lib/auth/login-view";
import { brandForHeaders } from "@/lib/programs/brand";

// Sign-up and sign-in are one passwordless flow. On BCC hosts /signup shows the
// same page with sign-up wording. Elsewhere it hands over to /login unchanged.
export async function generateMetadata(): Promise<Metadata> {
  return brandForHeaders(await headers()) === "bcc" ? bccAuthMetadata("Sign up") : loginMetadata();
}

export default async function SignupPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (brandForHeaders(await headers()) !== "bcc") {
    const qs = new URLSearchParams(Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string"));
    redirect(`/login${qs.size ? `?${qs}` : ""}`);
  }
  return <LoginView mode="signup" />;
}
