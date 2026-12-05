<!--
The "pr-description" check reads this description. It fails until the issue
link, "What and why" and "How tested" are filled in, and until the Migrations
section is filled in for any PR that adds a migration.
-->

## Linked issue

<!--
The issue this PR closes. It must be on the "BCC Academy Work" board:
https://github.com/users/BeyondCodeCollective/projects/1
No issue yet? Create one on the board first, then link it here.
-->
Closes #

## What and why

<!-- What changes, for whom, and why we need it. A few sentences is plenty. -->

## How tested

<!-- What you ran or clicked through, and what you saw. Add screenshots for UI changes. -->

## Migrations

<!--
Leave "None" if this PR adds nothing under supabase/migrations/.

If it does, replace None with these two lines, filled in:
Who applies it to prod: @name
When: before merge / right after merge / a date

Merging does not touch the prod database. Migrations are applied by hand,
so a migration nobody owns never runs, and the code that needs it breaks.
-->
None
