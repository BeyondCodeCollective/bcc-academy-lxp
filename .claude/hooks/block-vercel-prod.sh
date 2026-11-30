#!/bin/bash
# Blocks `vercel --prod` / `vercel deploy --prod`. Exit 2 + stderr blocks the
# call without emitting JSON, so no quoting or echo portability issues.
cmd=$(jq -r '.tool_input.command // ""')
if printf '%s' "$cmd" | grep -Eq '(^|[;&|[:space:]])vercel([[:space:]]+deploy)?[[:space:]]+(.*[[:space:]])?--prod'; then
  cat >&2 <<'MSG'
BLOCKED: use the GitHub workflow instead of `vercel --prod`.
1. Create a feature branch  2. Commit  3. Push  4. Open a PR  5. Merge on GitHub; Vercel auto-deploys.
Why: deploying locally from non-main branches causes code mismatches. GitHub is the source of truth.
MSG
  exit 2
fi
exit 0
