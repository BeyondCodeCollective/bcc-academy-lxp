import { headers } from "next/headers";
import { getClientIp, rateLimit } from "@/lib/rate-limit";

/**
 * Per-IP cap for a public server action. Returns the message to show the
 * visitor when they are over the cap, or null when the call may proceed.
 * Same in-memory limiter as the API routes; see src/lib/rate-limit.ts.
 */
export async function publicActionLimit(opts: {
  scope: string;
  max: number;
  windowMs: number;
}): Promise<string | null> {
  const ip = getClientIp(new Request("http://local", { headers: await headers() }));
  const rl = rateLimit({ key: ip, scope: opts.scope, max: opts.max, windowMs: opts.windowMs });
  return rl.ok ? null : "Too many attempts. Please try again in a few minutes.";
}
