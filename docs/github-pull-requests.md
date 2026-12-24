# GitHub pull requests on issues

This pilot is opt-in. A site operator binds an installed GitHub App to a workspace and a list of readers. No tracker administrator or member sees PR metadata by default. This release supports GitHub.com only.

## Connect a test repository

1. Apply the Drizzle migrations through 0050 and deploy the Worker and client together. Verify that the schedule includes `1-59/5 * * * *`. Use separate apps and keys for staging and production.
2. Create a GitHub App with **Pull requests** read-only and the required **Metadata** read access. Subscribe to pull request events. Enable webhooks with JSON payloads, TLS verification and a randomly generated secret. Use the direct Worker URL ending in `/api/scm/hooks/github`. Install it on selected repositories. Record the app ID, installation ID and the numeric destination repository ID from GitHub. The initial ping may receive 404 until configuration is enabled.
3. Generate the app key. GitHub supplies PKCS#1 PEM. Convert it locally with `openssl pkcs8 -topk8 -nocrypt -in github-app.pem -out app-pkcs8.pem`. Protect both files and keep them out of version control. Store the actual multiline PKCS#8 PEM as the Worker secret `GITHUB_APP_PRIVATE_KEY`, the webhook secret as `GITHUB_WEBHOOK_SECRET`, and the app ID as `GITHUB_APP_ID`.
4. Obtain approval from the repository owner for each person receiving a copy of PR titles, author logins, repository names, numbers, links and states. The tracker does not check individual GitHub membership. Removing GitHub access alone does not revoke these copies. Keep a repository disconnected if this sharing model is unsuitable.
5. Identify the workspace and approved readers in the target D1 database. Replace the example current or reserved code in this read-only query. The built-in workspace uses lifecycle 0. Each other workspace has its own permanent lifecycle ID until deletion.

```sql
SELECT c.workspace, coalesce(l.id,0) AS lifecycle, u.id AS reader, u.name
FROM workspace_codes c
JOIN users u ON u.workspace=c.workspace
LEFT JOIN workspace_lifecycle l ON l.workspace=c.workspace
WHERE c.code='mobile-app' AND u.blocked=0 AND u.pending=0
  AND (c.workspace='uat' OR l.id IS NOT NULL) AND l.delete_at IS NULL;
```

6. Set the Worker secret `SCM_REPOSITORIES` to a JSON array. Replace every example value. Use one entry per destination repository and workspace. Use the exact owner/repository path. Never copy IDs across environments or reuse settings for a restored project without checking them.

```json
[
  {
    "provider": "github",
    "installation": 12345,
    "repository": 67890,
    "path": "example/mobile",
    "lifecycle": 42,
    "readers": [17, 25]
  }
]
```

7. Open an issue as an approved reader, choose **Copy issue key**, and put the key in a PR title or a source branch such as `feature/MOBILE-APP-007-login`. Check the GitHub App's delivery log for HTTP 202. Confirm the Development section updates on the next 30-second poll or reopen the issue. Verify that an unlisted workspace member sees no section. Change the title, close, reopen and merge the test PR. The tracker issue status and history must stay unchanged.

## Operation and removal

- The webhook accepts signed payloads up to 1 MiB. A successful response means an event was accepted or intentionally ignored. For matching deliveries the Worker records a durable refresh before acknowledging and requests the latest PR with a short-lived, repository-scoped installation token. Matching uses complete keys in the title and source branch, including reserved workspace aliases. Remove all references to unlink. No raw payload, PR body, branch name or GitHub token is stored in D1.
- The pilot starts with delivered events. For existing PRs edit the title or redeliver a pull request event from GitHub. There is no initial inventory or automatic discovery of missed first deliveries. Known links refresh every 12 hours. An independent five-minute cron retries failed work and checks up to eight due rows per run. Check logs for `SCM refresh deferred`. Missing access hides the affected binding on a 401, 403, 404 or 422. Snapshots older than 24 hours disappear from reads. The UI shows up to 50 links.
- Remove a reader ID to revoke tracker visibility. Remove a binding or set the configuration to `[]` to disable visibility and ingestion. Uninstall the app or remove repository access on GitHub, too. Signed removal events clear the configured binding. Deleting a workspace cascades to snapshots. To erase retained cache data after disconnecting, inspect `SELECT DISTINCT workspace, lifecycle, binding FROM scm_pulls` and delete only the disconnected binding using all three values. Removing all configuration alone leaves cached rows in D1. The cache is excluded from project archives.
- For a repository rename, update the path and redeliver PR events. To rotate credentials, replace the app key and webhook secret in both systems, revoke the old credentials, then redeliver missed events.

## Adding providers

Register an adapter in `server/scm/index.mjs`. Implement configuration validation, stable binding identity, authenticated event routing to configured destinations, and a loader returning the current snapshot. The loader owns URL construction and state mapping. The shared layer handles durable scheduling, stale completion guards, matching, authorization and display. GitLab and Bitbucket need their own verification and API clients. An AWS relay will also need a durable signed snapshot and sequence check if it cannot support a direct read. No routes accept those providers yet.
