import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(__dirname),
  },
  // The platform atlas route serves a generated standalone HTML file via
  // readFile; without an explicit trace entry the bundler drops it from the
  // serverless output and the route 500s only in production.
  outputFileTracingIncludes: {
    "/platform-atlas": ["./src/app/platform-atlas/atlas.html"],
    // PDF exports load these local fonts at runtime in the server function.
    "/api/mvp/export": ["./public/fonts/patika/Patika-Regular.otf", "./public/fonts/patika/Patika-Bold.otf"],
  },
  experimental: {
    serverActions: {
      // Default is 1MB, which silently killed admin image uploads (landing
      // hero, course covers) before the action's own checks ever ran — the
      // client just saw "Upload failed". Sized above the app-level caps
      // (8MB images, 40MB hero videos).
      bodySizeLimit: "45mb",
    },
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      { protocol: "https", hostname: "*.supabase.co" },
      { protocol: "https", hostname: "images.pexels.com" },
      { protocol: "https", hostname: "img.evbuc.com" },
    ],
  },
  async redirects() {
    return [
      // /library was the series index. The one Learn page now lives on the marketing site; episode pages stay here.
      { source: "/library", destination: "https://www.wearebcc.org/en/learn", permanent: true },
      {
        source: "/dashboard/apply/:slug",
        destination: "/apply/:slug",
        permanent: true,
      },
      // The BGC holiday party page was created with a full URL as its slug.
      // It now lives at /bgc/bay-area-holiday-party; keep the old links alive.
      {
        source: "/:prefix(bgc|bcc)/https-bccacademy-io-events-black-girls-code-bay-area-holiday-party-register",
        destination: "/bgc/bay-area-holiday-party",
        permanent: true,
      },
      // Short shareable alias for the BGC Roblox landing page
      {
        source: "/bcc/roblox",
        destination: "/bcc/bgc-roblox",
        permanent: false,
      },
      // Landing pages moved from /camp/* to /bcc/* — keep old links alive.
      {
        source: "/camp/roblox",
        destination: "/bcc/bgc-roblox",
        permanent: false,
      },
      {
        source: "/camp/:slug",
        destination: "/bcc/:slug",
        permanent: false,
      },
      // Old feature HTML page → new help center
      {
        source: "/bcc-academy-features.html",
        destination: "/help",
        permanent: true,
      },
      {
        source: "/bcc-academy-features",
        destination: "/help",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      // Old Library episode URLs (the video's own slug) -> 308 to /library/<series>/part-<n>.
      // The handler looks up the part number; real part-<n> paths skip this and hit the page.
      { source: "/library/:series/:video((?!part-[1-9][0-9]*$)[^/]+)", destination: "/api/library/legacy/:series/:video" },
      // Friendly URL for the BGC × BCC operating-system follow-along deck.
      { source: "/empower", destination: "/follow/empower-7ee93ad328.html" },
      // public/ has no directory index — the bare sandbox URL needs this.
      {
        source: "/sb-70b5998ecca0279f85404f66",
        destination: "/sb-70b5998ecca0279f85404f66/index.html",
      },
    ];
  },
  async headers() {
    // Dev-only allowance so impeccable live mode can load. Guarded by NODE_ENV.
    const __impeccableLiveDev =
      process.env.NODE_ENV === "development" ? " http://localhost:8400" : "";
    // hCaptcha on the sign-in forms loads its script, iframe challenge, styles
    // and API calls from these hosts. Only allowlisted once the site key is set
    // (issue #1416), so the policy is unchanged while CAPTCHA ships dark.
    const hcaptcha = process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY
      ? " https://hcaptcha.com https://*.hcaptcha.com"
      : "";
    // Cloudflare Turnstile loads its script and challenge iframe from here.
    // Only allowlisted once the site key is set.
    const turnstile = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ? " https://challenges.cloudflare.com" : "";
    // Sentry ingest host, derived from the DSN so nothing is allowlisted while
    // error tracking is off (issue #1421).
    let sentryIngest = "";
    try {
      const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
      if (dsn) sentryIngest = ` https://${new URL(dsn).host}`;
    } catch {}
    const cspReport = [
      "default-src 'self'",
      // *.zoom.us in script-src: the Meeting SDK lazy-loads feature modules
      // (whiteboard, etc.) from Zoom's static hosts at runtime.
      // blob: in script-src: the SDK bootstraps its media pipeline by injecting
      // <script src="blob:..."> elements and importScripts(blob:) inside its
      // workers — worker-src blob: alone only allows spawning the workers, not
      // these script loads, so join() still hung after #610.
      // www.eventbrite.com in script/frame/connect: the embedded checkout on
      // campaign landing pages loads eb_widgets.js and mounts the checkout
      // iframe from there. img.evbuc.com below was allowlisted all along —
      // these three were missed when CSP went enforced, killing the embed.
      `script-src 'self' 'unsafe-eval' 'unsafe-inline' blob: https://www.youtube.com https://va.vercel-scripts.com https://www.googletagmanager.com https://connect.facebook.net https://*.zoom.us https://www.eventbrite.com${hcaptcha}${turnstile}${__impeccableLiveDev}`,
      `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://*.zoom.us${hcaptcha}`,
      "img-src 'self' data: blob: https://*.supabase.co https://*.public.blob.vercel-storage.com https://images.pexels.com https://img.evbuc.com https://i.ytimg.com https://image.mux.com https://*.google-analytics.com https://*.googletagmanager.com https://www.facebook.com https://*.zoom.us",
      // The Zoom Meeting SDK spawns its audio/video pipeline as blob: workers.
      // Without an explicit worker-src the browser falls back to script-src
      // (no blob:) and silently kills them — join() then never calls back and
      // the embed hangs on "Connecting to session…" forever.
      "worker-src 'self' blob:",
      "font-src 'self' data: https://fonts.gstatic.com",
      // *.blob.vercel-storage.com: class recordings imported from Zoom are
      // served from the private Blob CDN via a presigned URL. Without it the
      // <video> element renders and then silently refuses to load — the element
      // being present is NOT evidence the media plays.
      "media-src 'self' https://*.supabase.co https://*.blob.vercel-storage.com https://images.pexels.com https://videos.pexels.com",
      `frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.mux.com https://zoom.us https://*.zoom.us https://www.eventbrite.com${hcaptcha}${turnstile}`,
      // analytics.google.com (bare host, which *.analytics.google.com does not
      // match) and stats.g.doubleclick.net: GA4 sends its collect pings there;
      // the production console showed both blocked on every page.
      // www.google.com in connect-src: GA4 dual-sends events to
      // google.com/g/collect (consent-mode pings) alongside
      // *.google-analytics.com — the sweep's CSP tripwire caught these
      // being dropped on most dashboard pages.
      `connect-src 'self' https://*.supabase.co https://*.resend.com https://va.vercel-scripts.com https://*.google-analytics.com https://*.analytics.google.com https://analytics.google.com https://stats.g.doubleclick.net https://*.googletagmanager.com${sentryIngest} https://zoom.us https://*.zoom.us wss://*.zoom.us https://www.eventbrite.com https://www.google.com https://www.facebook.com https://connect.facebook.net${hcaptcha}${turnstile}${__impeccableLiveDev}`,
      "report-uri /api/csp-report",
    ].join("; ");

    const baseHeaders = [
      {
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains; preload",
      },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Permissions-Policy",
        value: "camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=()",
      },
      // Enforced (was Report-Only). The allowlist above was validated against
      // the report stream, so enforcing now blocks XSS exfiltration/resource
      // injection rather than only reporting it. Follow-up: drop 'unsafe-inline'
      // / 'unsafe-eval' from script-src by nonce-ing the GA + Zoom inline
      // scripts — that's the remaining gap for full script-injection defense.
      { key: "Content-Security-Policy", value: cspReport },
    ];
    return [
      { source: "/(.*)", headers: baseHeaders },
      // The Zoom embed page must be frameable by the app itself — the global
      // DENY would block the <iframe> before the SDK ever loads
      {
        source: "/api/zoom-frame",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
      // Unlisted team sandbox: token-named static folder, kept out of search
      // engines by header (deliberately NOT in robots.ts, which would leak the
      // path). CSP is relaxed here because the folder serves hand-uploaded
      // standalone HTML prototypes that pull from arbitrary CDNs.
      {
        source: "/sb-70b5998ecca0279f85404f66/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          {
            key: "Content-Security-Policy",
            value:
              "default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; frame-ancestors 'self'",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
