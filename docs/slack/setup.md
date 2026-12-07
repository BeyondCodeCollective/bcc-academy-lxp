# Slack agent setup

The Slack agent lets the platform owners change LXP data from Slack. The admin stays the main place. Slack is a remote control over the same data: every change goes through the same functions the admin screens call, so there is no second copy of the logic or the data.

## What it can do (v1)

Message the bot in a DM, or @mention it in a channel, and describe one change. It replies with a card showing the current value and the new value. Nothing is written until you press Confirm.

| Say something like | What changes | Same code as |
|---|---|---|
| "Move session 3 of Security+ to Dec 18 at 6:30pm" | The session's date and time in the course schedule | Admin, Edit course (`saveTrackOverview`) |
| "Tell the Network+ course class starts at 7pm tonight" | Posts a course announcement. It also emails and pushes to enrolled learners who have not opted out, exactly as the admin form does. The card says so. | Admin, Announcements |
| "Add a@x.org and b@x.org to the Security+ allowlist" | Adds the missing emails to the course allowlist. No invitation email is sent. | Admin, Allowlist |
| "On the Home for the Summer page, change the subhead to ..." | One line of landing page copy (eyebrow, headline, subhead, button labels, footer, search title and description) | Admin, Landing pages |

Courses and pages are matched by name against the database. If a name matches nothing or matches several, the bot asks which one you mean and does not guess. When the model is unreachable it says so and the admin keeps working.

## Safety rules built in

- Every request is verified with the Slack signing secret, and anything older than five minutes is rejected as a replay.
- Only master emails (`isMasterEmail`) can use it. The Slack user is mapped to an email with `users.info`, then to an LXP account. Everyone else gets a polite refusal. Authorization is checked again when Confirm is pressed.
- Only the person who asked can press Confirm, and a card expires after 15 minutes.
- On Confirm the bot re-reads the live value. If it changed since the card was shown (someone edited it in the admin, or you pressed Confirm twice), it refuses and shows the new state.
- Every confirmed change is written to `admin_access_log` with `action = 'slack_change'`, the Slack user id, the email, and the before and after values in `metadata`.
- Mentions in a channel get an ephemeral card that only the requester sees.

To let program admins use it later, set `ALLOW_NON_MASTER` to `true` in `src/lib/slack-agent/authz.ts`. Each action already declares the capability its admin screen needs, and the shared functions enforce the program boundary for non-master actors.

## Environment variables

| Variable | Required | What |
|---|---|---|
| `SLACK_SIGNING_SECRET` | yes | Slack app, Basic Information, Signing Secret |
| `SLACK_BOT_TOKEN` | yes | Slack app, OAuth & Permissions, Bot User OAuth Token (`xoxb-...`). The existing Slack DMs use the same variable. |
| `SLACK_TEAM_ID` | yes | Workspace id (`T...`). Events and clicks from any other workspace are ignored. |
| `SLACK_PROPOSAL_SECRET` | yes | A long random string you generate (for example `openssl rand -base64 48`). It signs the data behind each Confirm button, separately from Slack's signing secret, so a leaked signing secret cannot forge a change. Never reuse another secret. |
| `CLOUD_ROUTINE_FIRE_URL`, `CLOUD_ROUTINE_FIRE_TOKEN` | no | Enables the cloud task action. Steps in `docs/runbooks/gfx-cloud-tasks.md`. |

Without all four, `/api/slack/events` and `/api/slack/interactions` return 503 and nothing else changes. The language model uses the same gateway settings as the rest of the platform (`src/lib/ai/model.ts`).

## Before the env vars go on prod

Apply `supabase/migrations/20261205200000_slack_change_claim_unique.sql` first. It adds a unique index on the audit log's claim id. The agent writes the audit row before it changes anything, and that index is what makes two simultaneous Confirm clicks run once. Without it the claim is not atomic. The migration is not applied by the PR; whoever applies prod migrations does it, then sets the variables.

## Install steps (about 10 minutes)

1. Go to api.slack.com/apps, choose Create New App, From a manifest, pick the BGC workspace, and paste `docs/slack/app-manifest.yml`. Check the two request URLs point at the production domain.
2. Install the app to the workspace. Copy the Bot User OAuth Token.
3. Copy the Signing Secret from Basic Information.
4. In Vercel (project `learning-portal`), add `SLACK_SIGNING_SECRET`, `SLACK_BOT_TOKEN`, `SLACK_TEAM_ID` and `SLACK_PROPOSAL_SECRET` as Sensitive production variables, then redeploy.
5. In the app's Event Subscriptions page, Slack sends a challenge to the request URL. It shows Verified once the deploy is live with the secret set.
6. Open the app in Slack (Apps, GFX), and send "hello". It should reply with what it can do.
7. Try a harmless change on a test course and check the row in `admin_access_log` (`action = 'slack_change'`, `resource` starts with `slack:`, `metadata.status` is `ok`, `failed` or `partial`). `partial` means the change threw partway: check the target in the admin before retrying.

Keep the workspace invite-only. The agent trusts Slack's verified workspace email to identify you.

## Adding a Payload adapter later

The wearebcc.org site runs on Payload and is out of scope for v1. The action list is the extension point: each entry in `src/lib/slack-agent/actions.ts` is an `ActionDef` with `prepare` (resolve the target and build the current-versus-new card), `readCurrent` (re-read the live value for the stale check), `describeValue`, and `execute`.

A Payload adapter would add entries with new kinds (for example `payload_page_copy`), add the kinds to `ACTION_KINDS` and the model schema in `understand.ts`, and implement the four functions against Payload's Local API or REST API from a small shared module that the Payload admin hooks also call. The signing, confirm card, expiry, stale check and audit log need no changes. Its audit rows would use a `payload:` prefix in `resource`.
