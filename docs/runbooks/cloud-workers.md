# Running workers in Claude cloud sessions

Use this when the Mac and the Orca coordinator are off (travel, outages). Cloud scheduled tasks run on the Max subscription and need no local machine. Two pilots worked: trigger `trig_01H6hfE3ZNXUYkTrXNWFtxdV` (nightly read-only board triage) and a one-off that pushed `claude/cloud-pilot-draft` and opened draft PR #1535.

## Cloud task or Orca worker

Use an Orca worker when the job needs hooks, local skills, MCP servers, a dev server, screenshots, or `pnpm dev` against `.env.local`. Use a cloud task when the job is a self-contained repo change that tests and lint can verify, a read-only audit or triage, or anything that must run while the Mac is off. Cloud tasks cannot see local files or secrets, so anything needing prod data or credentials stays with a human.

## Create one

Type `/schedule` in Claude Code and describe the task, or open the routines page on claude.ai and create a routine by hand. Pick the repo `BeyondCodeCollective/bcc-academy-lxp`, paste the prompt, and choose a cron schedule or a single time. For a one-off, pick a time a few minutes ahead, or create it and press "run now".

## Prompt template: worker that opens a draft PR

Fill in the angle brackets, then paste the whole block.

```
You are a cloud worker for BeyondCodeCollective/bcc-academy-lxp.
Task: <one clear outcome, with the files or area involved>.
Board issue: #<issue number>.

Hard rules:
1. Work on a new branch named claude/<short-slug>. Never push to main.
2. Open the PR as a DRAFT. Never mark it ready for review. Never merge it.
3. Never touch production data. Never run or apply migrations. If the task needs
   one, write the SQL file in supabase/migrations/ and say in the PR that Fonz applies it.
4. Read CLAUDE.md and AGENTS.md first. US English. No em dashes anywhere.
5. Before pushing, run pnpm test, pnpm lint, pnpm tsc --noEmit and
   node scripts/check-us-english.mjs. Report any that fail, in the PR.
6. The PR body follows .github/pull_request_template.md: a "Closes #<issue>"
   link, what and why, how tested, and who applies any migration.
7. Anything about money, credentials, prod data or a taste call: do not do it.
   List it in the PR instead.

Open the PR with the REST API (gh pr create fails here, see Known limits):
  gh api repos/BeyondCodeCollective/bcc-academy-lxp/pulls \
    -f title="<title>" -f head="claude/<short-slug>" -f base=main \
    -F draft=true -f body="$(cat /tmp/pr-body.md)"

Finish by printing the PR URL and what is untested.
```

## Known limits found in the pilots

- `gh pr ...`, `gh issue ...` and `gh project ...` fail because the cloud proxy blocks GraphQL. Use `gh api repos/BeyondCodeCollective/bcc-academy-lxp/...` (REST) instead: `pulls` to open a PR, `issues/<n>/comments` to comment, `issues/<n>/labels` to label. Adding a PR to project 1 needs GraphQL, so a cloud worker cannot do it. The coordinator or Fonz adds it afterward.
- The PR-create command above was written from the REST docs, not copied from the pilot. The pilot PR #1535 body and branch do not record the command it used, so check it on the first real run.
- Repo hooks, user-level skills (`/humanizer`, `/impeccable`) and local MCP servers do not carry over. Only a committed `CLAUDE.md` and skills committed to the repo load. Put every rule the task needs in the prompt, and do not rely on global rules.
- No `.env.local`, so nothing can reach Supabase, Resend or Vercel. Tests that need those will fail or skip.
- Tasks have an hourly fire cap. Do not schedule more than a few runs in the same hour, and stagger crons.
- A one-off that you start with "run now" will still fire at its scheduled time. Pause or delete it right after "run now", or you get a duplicate branch and PR.

## Inspect a run

Open the routines page on claude.ai, pick the task, then the run, to see the transcript and any PR link. From Claude Code, the `RemoteTrigger` tool does the same: `list_runs` with the trigger id, then `get_run_log` with the run id. Check the draft PR for the "How tested" section before trusting it, and confirm CI is green.

## After a cloud PR

The worker never merges. Review the draft, mark it ready yourself, add it to the board (Status Needs you), and merge under the usual rules in CLAUDE.md. Prod migrations are applied by Fonz only.
