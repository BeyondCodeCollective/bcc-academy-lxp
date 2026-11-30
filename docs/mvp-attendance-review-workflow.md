# Attendance review handoff

Instructors open **Attendance reviews** from the instructor page, select an authorized learner/course and session, and load its review. Admins may also open the form from the MVP learner evidence drawer.

1. Submit historical eligibility evidence, the proposed attendance outcome, and an attendance evidence reference/reason.
2. A different, explicitly assigned program owner opens the same learner/session, reads the immutable submission, and signs off.
3. Refresh the MVP dashboard to load the finalized attendance. Pending or outdated submissions never count toward KPIs. Corrections require new evidence and another sign-off; finalized history is retained.

Unknown eligibility/outcomes may be submitted and finalized as unresolved; they do not become verified presence or absence. Current enrollment only establishes access, not historical eligibility. Unconfirmed delivery or ambiguous ownership blocks writes. Self-paced content activity is a separate workflow.

## Deployment and assignments

Apply `20261130010000_mvp_attendance_two_stage.sql` through the normal reviewed migration process, after the two existing attendance-review migrations. Deploy the matching application changes. During a mixed-version rollout the old single-stage save fails closed because its service-role execute grant is revoked.

The migration does not assign owners or modify attendance. After confirming Linda's authenticated student UUID and the specific program UUIDs, a database administrator must insert those exact pairs into `mvp_attendance_review_owners`. Do not infer assignments from names, emails, home-program stamps, or admin roles. No application endpoint can grant itself ownership. An owner must also retain scoped staff access; super-admins need an explicit assignment too. Remove the pair to revoke sign-off authority.

The new tables use RLS with no browser policies. Service role has read access only; writes go through service-only RPCs. The server reauthorizes program/course/enrollment on each operation. The approval transaction locks its submission and owner assignment, checks the current finalized revision under the existing session lock, and appends the final review atomically.

`mvp_attendance_review_submissions` preserves instructor identity/time and evidence; `finalized_review_id` links the owner's signed decision. Finalized review history continues in `mvp_attendance_reviews`. Existing finalized records remain unchanged.

## Validation and limits

Schedule resolution matches the dashboard's canonical-owner override, local fallback, and required elapsed sessions. Delivery requires exactly one completed course/week record. Historical check-ins use the shared ownership resolver; ambiguous records block submission and sign-off. The database retains the existing conservative absence guard against any positive learner/course/session check-in, including foreign stamps: resolving such historical data may still be necessary before confirming absence.

The stored held timestamp records when the server verified delivery, not an inferred historical meeting time. The workflow currently requires a current scoped enrollment; it does not restore removed historical rosters. Revocation, failed reads, missing migration, stale revisions, and failed writes must surface as errors rather than success or empty evidence.

Before production acceptance: configure reviewed owner assignments, exercise instructor submission and separate owner sign-off with real authorized accounts, verify preview/cross-program denial, then refresh filtered and unfiltered MVP results. Never use production learners for fabricated attendance tests.
