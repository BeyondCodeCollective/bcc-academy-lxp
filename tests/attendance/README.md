# Local attendance browser regression

This test drives the real Next.js form and server actions using invented accounts and an in-memory Supabase stub. It does not validate PostgreSQL RPC transactions, RLS, or production deployment. No production records are used.

Use an isolated copy of the checkout without `.env*`, `.next`, or `.git`; link its `node_modules` to the installed dependencies. This prevents local developer credentials or the existing dev server from entering the test run.

In that copy, start these in separate terminals:

```sh
STUB_PORT=54409 node tests/e2e/support/attendance-stub.mjs
NEXT_PUBLIC_SUPABASE_URL=http://localhost:54409 NEXT_PUBLIC_SUPABASE_ANON_KEY=fake-anon-key SUPABASE_SERVICE_ROLE_KEY=fake-service-key pnpm exec next dev --webpack -p 3110 --hostname 127.0.0.1
E2E_PORT=3110 pnpm exec playwright test -c playwright.attendance.config.ts
```

Uses installed Chrome, desktop and mobile viewports, one worker. The test blocks non-local browser requests. The stub binds only to loopback and resets its invented state before each scenario. Do not expose it beyond the local machine.

Checks: required evidence fields; unknown eligibility disables outcomes; failed submission preserves input; pending evidence leaves finalized totals unchanged; instructor and unassigned super-admin have no sign-off control; assigned independent owner signs off; failed approval preserves pending evidence; finalized history survives reload; direct approval requests reject unassigned super-admins, students, and student-preview mode; refreshed learner evidence shows verified presence while unrelated unknown requirements remain; Overview Refresh now completes; history-load failures are distinct from empty history.

The fake admin is the assigned owner. The fake super-admin is an unassigned dashboard viewer, because the MVP page currently restricts non-Commitments views to super-admins. Database approval behavior is simulated; production acceptance still needs the reviewed migration and explicit owner assignments.
