# GFX cloud tasks (run work while your Mac is off)

Slack message to GFX, then Confirm, then GFX fires a Claude cloud routine. Billed to your Claude subscription. Owners only.

## One-time setup (Fonz)

1. In claude.ai, open Claude Code on the web, then Routines, and create a routine. Give it the prompt and repo access you want a cloud task to have. Leave it without a schedule.
2. Add an API trigger to the routine. Copy the fire URL it shows.
3. Generate the token for that trigger. It is shown once, so copy it straight into Vercel.
4. In Vercel (`learning-portal`, Production), add `CLOUD_ROUTINE_FIRE_URL` and `CLOUD_ROUTINE_FIRE_TOKEN`. Mark the token Sensitive. Redeploy.
5. In Slack, DM GFX: "run in the cloud: <what you want>". Click Confirm. The reply carries the run link when the API returns one.

## Behavior

- Without both variables, GFX says cloud tasks are not set up.
- Limit: 5 starts per hour (the routine API also has its own hourly cap).
- Every start is written to `admin_access_log` as `slack:cloud_task:routine`. The token and URL are never logged or shown.
- The request text is sent as the run text. Keep it under 600 characters.

## If it fails

- "refused it (HTTP 401/403)": the token was revoked or is wrong. Generate a new one and update Vercel.
- "did not answer": the run may or may not have started. Check Routines in claude.ai before asking again.
