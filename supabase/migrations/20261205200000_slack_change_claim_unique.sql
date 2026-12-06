-- Slack agent (#1503): one Confirm click, one execution.
-- The agent inserts an admin_access_log row with a claim_id BEFORE it runs a
-- change. This partial unique index makes that insert the atomic claim: when two
-- clicks race, the second insert fails with 23505 and never executes.
-- Apply this BEFORE the Slack env vars go on prod. Without it the claim is not atomic.
create unique index if not exists admin_access_log_slack_claim_uniq
  on admin_access_log ((metadata ->> 'claim_id'))
  where action = 'slack_change';
