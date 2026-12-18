import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { brandForHeaders } from "@/lib/programs/brand";
import { BccSiteHeader } from "@/components/events/bcc-site-header";
import { BccSiteFooter } from "@/components/events/bcc-site-footer";
import { bccFontClass } from "@/components/events/bcc-font";
import { getSessionContext } from "@/lib/auth/session";
import { BccAppHeader } from "@/components/bcc/app-header";
import { SubmitForm } from "./submit-form";
import "./code-along.css";

export const metadata = {
  title: "Share your Code Along app | Beyond Code Collective",
  description: "Built the Code Along playlist app? Send it to the BCC team with a link, a recording or screenshots.",
};

// Public, works signed out. BCC only: the BGC host gets a 404 (a static route wins over [program]/[slug]).
export default async function CodeAlongSubmitPage() {
  if (brandForHeaders(await headers()) === "bgc") notFound();
  const signedIn = Boolean((await getSessionContext())?.userId);
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
  return (
    <div data-events-skin="bcc" className={`min-h-screen ${bccFontClass}`}>
      {signedIn ? <BccAppHeader /> : <BccSiteHeader signedIn={false} current="dashboard" />}
      <main className="ca">
        <SubmitForm turnstileSiteKey={siteKey} signedIn={signedIn} />
      </main>
      <BccSiteFooter />
    </div>
  );
}
