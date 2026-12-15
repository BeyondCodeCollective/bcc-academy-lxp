import type { Metadata, Viewport } from "next";
import dynamic from "next/dynamic";
import { Geist, Geist_Mono, Archivo } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { TextScaleProvider } from "@/components/text-scale-provider";
import { GoogleAnalyticsProvider } from "@/components/google-analytics-provider";
import { MetaPixelProvider } from "@/components/meta-pixel-provider";
import { headers } from "next/headers";
import { brandForHeaders } from "@/lib/programs/brand";
import { siteMetaFor } from "@/lib/site-meta";
import "./globals.css";

const AuthErrorBanner = dynamic(
  () => import("@/components/auth-error-banner").then((m) => m.AuthErrorBanner),
);

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

// Display face for headings — editorial weight/character on top of the SF body.
const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// Brand-aware: learn.wearebgc.org gets the BGC title and social card copy;
// every other host keeps the BCC Academy metadata.
export async function generateMetadata(): Promise<Metadata> {
  const m = siteMetaFor(brandForHeaders(await headers()));
  return {
    title: m.titleTemplate ? { default: m.title, template: m.titleTemplate } : m.title,
    description: m.description,
    metadataBase: new URL(m.origin),
    manifest: "/manifest.json",
    openGraph: {
      title: m.shortTitle,
      description: m.shortDescription,
      url: m.origin,
      siteName: m.siteName,
      type: "website",
      images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: m.imageAlt }],
    },
    twitter: {
      card: "summary_large_image",
      title: m.shortTitle,
      description: m.shortDescription,
      images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: m.imageAlt }],
    },
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${archivo.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans">
        <TextScaleProvider />
        <GoogleAnalyticsProvider />
        <MetaPixelProvider />
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-neutral-900 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-[#1D59FF]"
        >
          Skip to main content
        </a>
        <AuthErrorBanner />
        <main id="main-content" className="flex flex-1 flex-col">
          {children}
        </main>
        <Analytics />
      </body>
    </html>
  );
}
