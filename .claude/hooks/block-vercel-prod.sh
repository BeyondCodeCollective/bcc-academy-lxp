#!/bin/sh
# Blocks `vercel --prod` / `vercel deploy --prod`. Production deploys go through GitHub.
cmd=$(jq -r '.tool_input.command // ""')
if printf '%s' "$cmd" | grep -Eq "(^|[;&|(])[[:space:]]*((npx|bunx|yarn|pnpm([[:space:]]+dlx)?)[[:space:]]+)?vercel([[:space:]]+[^;&|'\"]*)?[[:space:]]--prod"; then
  echo "BLOCKED: no local production deploys. Push a feature branch, open a PR, merge on GitHub; Vercel auto-deploys from main." >&2
  exit 2
fi
exit 0
