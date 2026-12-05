# Error tracking and log drain (#1421)

## Sentry

Errors only, free plan. No tracing, replay or profiling.

- Server and edge: `src/instrumentation.ts` (`register` + `onRequestError`, which covers renders, route handlers, server actions and the proxy).
- Browser: `src/instrumentation-client.ts`, plus `captureException` in the `error.tsx` boundaries and `src/app/global-error.tsx`.
- Fully off when no DSN is set: `Sentry.init` is never called, and the CSP allows no Sentry host.
- PII: `src/lib/sentry/scrub.ts` drops user, request body, cookies, headers, query strings and extra data, keeps only navigation and network breadcrumbs (path only), and redacts email addresses in messages. Covered by `scrub.test.ts`.
- The CSP `connect-src` host is derived from `NEXT_PUBLIC_SENTRY_DSN` in `next.config.ts`. The old hardcoded host (a different Sentry org) is removed.
- Limitation: route handlers that catch their own errors and return a 500 are not reported. Call `Sentry.captureException` in those catch blocks as a follow-up.

### Env vars to add in Vercel (Fonz)

| Name | Value | Environments |
|---|---|---|
| `SENTRY_DSN` | project DSN | Production (add Preview only if you want preview noise) |
| `NEXT_PUBLIC_SENTRY_DSN` | same DSN | same as above, then redeploy: it is inlined at build time |

Create a free Sentry project (Next.js platform) and copy its DSN. Events carry `environment` (`VERCEL_ENV`) and `release` (`VERCEL_GIT_COMMIT_SHA`).

### Follow-up: source maps

Readable client stack traces need `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` plus `withSentryConfig` in `next.config.ts` (with `widenClientFileUpload`). Not done: no token yet.

## Log drain (not configured)

A Vercel log drain forwards runtime, build, static and edge logs to an external HTTPS endpoint or integration. It needs:

1. A Vercel plan that supports drains (Pro or Enterprise), set up by a team owner in Team Settings, Drains.
2. A destination: a vendor integration (Datadog, Axiom, Better Stack) or a custom HTTPS endpoint that verifies the drain signature secret and accepts JSON or NDJSON.
3. A choice of sources (lambda, edge, static, build), environments (Production only is cheapest) and sampling rate.
4. A PII check: request logs include paths and user agents, and our own `console.error` calls must not log emails or names (the learner audience includes minors).
5. A retention and cost decision at the destination.
