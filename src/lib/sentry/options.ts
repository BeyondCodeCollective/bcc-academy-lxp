import { scrubBreadcrumb, scrubEvent } from "./scrub";

// Shared init options for the client, server and edge runtimes. Callers only
// init Sentry when a DSN exists, so with no DSN the SDK is never loaded into
// the request path and preview/local runs behave as before.
export function sentryOptions(dsn: string) {
  return {
    dsn,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    release: process.env.VERCEL_GIT_COMMIT_SHA,
    // Errors only. No tracing, replay or profiling: free plan quota, and
    // replay would record learner screens.
    tracesSampleRate: 0,
    sendDefaultPii: false,
    maxBreadcrumbs: 30,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  };
}
