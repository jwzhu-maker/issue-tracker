# Project instructions

## Delivery workflow

After completing and verifying code changes for a user request:

1. Commit only the files relevant to the completed request. Preserve unrelated user changes.
2. Push the commit on a descriptive feature branch to `origin`.
3. Create a GitHub pull request targeting `main`, with a concise summary and the verification performed.
4. Once the commit is pushed and you have run the checks yourself (tests and lint), mark the pull request ready for review. Do not leave it as a draft; marking it ready also starts the Codex review.
5. Attach the pull request to the Codex task and report its URL to the user.
6. Before finishing, check the pull request's Codex review summary and unresolved review threads. Address every actionable Codex comment, rerun the relevant verification, commit and push the fixes, then check again until no unresolved Codex findings remain or an external blocker must be reported.

If repository or GitHub authentication prevents any delivery step, keep the local commit intact and report the exact blocked step.
