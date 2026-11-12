# Audit progress

Branch: `audit/overnight-20261112` (the mission text's `YYYYMMDD` placeholder resolves to 20261112; the branch already carries that name).

## Done

- [2026-11-12 02:11 PST] Phase 1, MAP: `AUDIT/00-map.md`
- [2026-11-12 02:11 PST] Phase 2.5, PRINCIPAL ENGINEER REVIEW: `AUDIT/ARCHITECTURE.md` and `AUDIT/CONVENTIONS.md`

Report-only run. No application code was changed. Nothing was run against any database or external service.

## In progress

Nothing.

## Next (in value order)

1. Phase 2, dead code report (knip, depcheck, route reachability). Start from the leads in ARCHITECTURE.md section 11.
2. Phase 4, tests on critical paths. Blocked in part: there is no reproducible schema or seed, so RLS tests need a schema baseline first.
3. Phase 3, static checks (tsc, eslint on `src` only, next build, audit, circular deps, bundle).
4. Phase 5, security and data. Start from ARCHITECTURE.md section 7.
5. Phase 6, REPORT.md and a single draft PR.

## Assumptions logged

- The request carried two conflicting run headers. No `AUDIT/` directory existed anywhere (this worktree, the main checkout, or git history), so Phases 1 and 2.5 had not been done and this run did those two only.
- No mission file containing `YYYYMMDD` exists in the repo, so there was no file to edit for that fix.
- Counts are grep pattern matches and include some false positives; each section of ARCHITECTURE.md says what was not verified.
- The audit docs are committed locally on the audit branch. Nothing was pushed and no PR was opened.

## Findings worth acting on before the audit finishes

- `/api/fde/voice` is an unauthenticated proxy to ElevenLabs (`src/app/api/fde/voice/route.ts:63`).
