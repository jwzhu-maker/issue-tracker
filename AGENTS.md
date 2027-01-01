# Project instructions

## Delivery workflow

After completing and verifying code changes for a user request:

1. Commit only the files relevant to the completed request. Preserve unrelated user changes.
2. Push the commit on a descriptive feature branch to `origin`.
3. Create a GitHub pull request targeting `main`, with a concise summary and the verification performed.
   - Include the key of every related issue in the pull request title or the branch name, such as `ISSUE-TRACKER-016` or `feature/ISSUE-TRACKER-016-fix`. The issue-tracker workspace is connected to this repository and uses the keys to link the pull request to its issues.
   - Use only keys that the user gave or confirmed, because a wrong key can change the status of an unrelated issue on merge. If you don't know the key, ask for it. Leave it out if the work has no issue.
4. Once the commit is pushed and you have run the checks yourself (tests and lint), mark the pull request ready for review. Do not leave it as a draft; marking it ready also starts the Codex review.
5. Attach the pull request to the Codex task and report its URL to the user.
6. Before finishing, check the pull request's Codex review summary and unresolved review threads. Address every actionable Codex comment, rerun the relevant verification, commit and push the fixes, then check again until no unresolved Codex findings remain or an external blocker must be reported.

If repository or GitHub authentication prevents any delivery step, keep the local commit intact and report the exact blocked step.

## GitHub Actions failures

Ignore GitHub Actions check failures on pull requests. The account's monthly Actions quota usually runs out early in the month, so jobs fail without ever starting. This is a billing limit, not a code problem. Do not investigate these failures, re-run them or comment on them. Run the tests and lint locally instead, and treat those results as the verification.
