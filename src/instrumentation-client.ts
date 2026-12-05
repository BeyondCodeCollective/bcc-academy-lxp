import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/sentry/options";

// Browser error tracking. Fully off unless NEXT_PUBLIC_SENTRY_DSN is set at
// build time. Global error and unhandledrejection handlers come with init.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) Sentry.init(sentryOptions(dsn));
