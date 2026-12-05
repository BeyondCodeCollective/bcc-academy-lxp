import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/sentry/options";

// Server and edge error tracking. Fully off unless a DSN is set.
const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;

export function register() {
  if (!dsn) return;
  Sentry.init(sentryOptions(dsn));
}

// Next calls this for render, route handler, server action and proxy errors.
export const onRequestError: typeof Sentry.captureRequestError = (...args) => {
  if (!dsn) return;
  return Sentry.captureRequestError(...args);
};
