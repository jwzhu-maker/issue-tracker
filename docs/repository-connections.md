# Repository connections

The tracker can show pull requests (PRs) and GitLab merge requests (MRs) in the **Development** section of an issue. Basic linking is read-only. Issue status, assignment, history, notifications and version fields stay unchanged unless additional [repository workflows](repository-workflows.md) are configured.

## Link a request

1. Open the issue and choose **Copy issue key** next to the share action.
2. Include the key in the PR title, such as `[MOBILE-APP-007] Fix session expiry`, or its source branch, such as `feature/MOBILE-APP-007-login`. For a fork, connect the destination repository.
3. Open the issue as a reader. The panel checks for updates on focus and every 30 seconds while visible. A link opens the provider, which still enforces its own access checks.
4. Remove the key from **both** title and branch to unlink. Merging or closing a request keeps its link. One request can reference several issues. One issue can have requests from several repositories.

Matching is case-insensitive and accepts current and reserved project codes, leading zeros and longer numbers. Put the full key first after a slash or inside brackets. A bare `#7`, a description, a comment or a commit message cannot create a link. The tracker limits a request to 64 distinct references. It discards unmatched titles and does not store source branch names.

To see approval counts, review decisions and CI results, follow [Reviews and build checks](reviews-and-checks.md). Each connection starts with both options off.

## Decide who may read the metadata

**Sharing grants a copy of private metadata.** A selected member can read the repository name, request number, title, author label, state, link and timestamps even without provider access. The tracker checks the browser session and active project membership on each read. Tracker API tokens and sample users cannot read this data. The panel is hidden from everyone without a grant, including project administrators.

Obtain the repository owner's approval for every reader. Removing someone at the provider alone does not revoke a tracker grant. Remove the member under **Readers** and save the change. If your policy requires matching individual provider permissions at all times, leave the repository disconnected.

## Site settings and project settings

The site operator configures the shared GitHub App once per deployment. Its ID, client ID, private key, slug and webhook secret identify the app and let the Worker verify deliveries. Each project connects selected repositories separately through **Project settings → Repository connections**. Installing the app alone gives no tracker member access.

The Worker uses `SCM_CONNECTION_KEY` to encrypt stored credentials. Each encrypted value is bound to the connection, workspace, project lifecycle and provider. Keep this key in the Worker secrets. Replacing it without a key rollover can interrupt connections across projects.

| Provider | What belongs to each project connection |
| --- | --- |
| GitHub | Authorized installation and selected repository |
| GitLab | Project, scoped access token and webhook verification token |
| Bitbucket Cloud | Repository, scoped access token and webhook secret |
| AWS CodeCommit | Repository and signed relay configuration. AWS credentials stay in the AWS account. |

Each project chooses readers, review and build access, and [workflow rules](repository-workflows.md#enable-automatic-changes-in-a-project) for its own repositories. A project can use multiple providers at once.

## Enable a small pilot

Use separate Worker secrets, provider applications and repositories for staging and production. Apply Drizzle migrations **0051** through **0064** in order after **0050_first_admin_handover** and before deploying this Worker. Deploy the frontend, including `/codecommit-relay.yaml`. Confirm the Worker has the `1-59/5 * * * *` maintenance schedule and the `SCM_HOOK_LIMITER` rate limit binding from `vite.config.ts`.

If a disposable staging database already ran the earlier, unmerged pilot migrations named `0050_scm_pulls` or `0051_scm_connections`, use a clean test database or reconcile its migration history before applying the renumbered files. Avoid rerunning table creation on an existing cache.

Set the allowlists first. The connection key enables self-service when the provider prerequisites below are present.

| Worker setting | Value |
| --- | --- |
| `SCM_WORKSPACES` | Comma-separated **original** workspace codes, e.g. `mobile-app,issue-tracker`. An omitted setting allows all workspaces. An empty string allows none. |
| `SCM_SIGNALS` | Optional site limit for `reviews,checks`. Both are available for administrator opt-in when omitted. An empty string disables both. |
| `SCM_WORKFLOWS` and `SCM_WORKFLOW_WRITES` | Site controls for [private rules, deployments and project automation](repository-workflows.md#rollout-controls). |
| `SCM_SIGNAL_METRICS` | Set to `true` during a pilot to log request counts, queue delay and read times. Off by default. See the [measurement guide](reviews-and-checks.md#recovery-and-release-checks). |
| `SCM_BITBUCKET_PIPELINES` | Set to `true` only if Bitbucket CI connections can read Pipelines in addition to commit statuses. |
| `SCM_PROVIDERS` | Comma-separated subset of `github,gitlab,bitbucket,codecommit`. An omitted setting allows all configured providers. An empty string disables them all. |
| `SCM_CONNECTION_KEY` | Worker secret containing 32 random bytes as 64 hex characters. Generate locally with `openssl rand -hex 32` and keep it out of source control. Without a valid key, managed connections are off. |
| `SCM_PREVIOUS_CONNECTION_KEY` | Temporary Worker secret for key rollover. Leave unset during normal operation. |
| `SCM_WEBHOOK_ORIGIN` | Public HTTPS origin of the Worker, e.g. `https://api.example.com`. Required for GitLab, Bitbucket and CodeCommit. Use the direct Worker origin without a path, credentials or query. |
| `GITHUB_APP_ID` and `GITHUB_APP_CLIENT_ID` | The GitHub App ID and its distinct client ID. Required for GitHub self-service. |
| `GITHUB_APP_PRIVATE_KEY` and `GITHUB_WEBHOOK_SECRET` | Worker secrets for the multiline PKCS#8 PEM and the GitHub App's random webhook secret. |
| `GITHUB_APP_SLUG` | Optional app slug to show an installation link in the tracker. |

The [original GitHub pilot](github-pull-requests.md) continues to use `SCM_REPOSITORIES` independently. Pilot entries are operator-managed and do not appear under Project settings. To migrate, record the approved access list, remove that pilot binding, then connect through the UI and reselect the readers. Avoid overlapping grants. Use the pilot guide for old cache removal.

## Connect a repository

Sign in through the browser as an administrator **in the target project**. Open **Project settings → Repository connections → Connect repository**, choose a provider, enter the fields below, confirm owner approval and choose **Continue**. Each project can have up to 50 managed connections. Each new connection starts with an empty reader list.

Complete authorization before the displayed expiry. GitHub codes last at most 15 minutes. Other pending setups expire after one hour. Save the webhook secret directly to the provider when shown. It cannot be retrieved later from the tracker. Use **Rotate credentials** or **Restart authorization** if setup details are lost.

After setup, choose **Refresh**, expand **Readers**, select the approved members, confirm sharing and choose **Save readers**. Review the receiving member list under **Recent changes**. Choose **Sync now** to advance an unfinished import or start another one, at most once per minute per connection. The first import covers open requests and recent changes since setup. It does not import the entire closed history.

In an issue’s **Development** section, administrators with reader access can choose **Sync now** for GitHub, GitLab and Bitbucket. If several repositories are available, select one. The one-minute limit per connection is shared with Project settings.

- **No linked pull requests yet.** Include the issue key in the new pull request’s title or source branch, then choose **Sync now**. Development checks the 50 most recently updated pull requests in the selected repository and fetches details only for matches. This works during an import and keeps the import’s place.
- **Already linked.** Development refreshes linked pull requests across all pages in the selected repository, including enabled reviews and build checks. Large batches finish in the background.

Webhooks and scheduled scans continue to discover new links automatically. To run a broader import or request an AWS CodeCommit sweep, use **Sync now** under **Project settings → Repository connections**.

The **Provider** list reflects the site's enabled providers and their configuration. For GitLab.com, Bitbucket Cloud and AWS CodeCommit, set `SCM_WEBHOOK_ORIGIN` to the public HTTPS origin of the tracker Worker and include the desired providers in `SCM_PROVIDERS`. For example, `github,gitlab,bitbucket,codecommit` allows all four. Deploy the updated settings and refresh the list. Enabling a provider grants no repository access on its own.

### GitHub.com

1. The site operator registers a GitHub App with **Pull requests** read-only and required **Metadata** read access. Enable the device flow. Enable JSON webhooks with TLS verification at `https://<worker-host>/api/scm/hooks/github`. Configure a random webhook secret, subscribe to pull requests and keep installation and repository selection events enabled.
2. Convert GitHub's generated private key locally with `openssl pkcs8 -topk8 -nocrypt -in github-app.pem -out app-pkcs8.pem`. Protect both files. Configure the GitHub settings above.
3. The repository administrator installs the app and chooses **Only select repositories**. If GitHub shows **No repositories**, the app owner should open **App settings → Permissions & events → Repository permissions**, set **Pull requests** to **Read-only** and save. In the installed app, approve the new permission request and select the target repository.
4. In the tracker, enter the `owner/repository` from the repository URL. If the repository already has a pending connection, choose **Restart authorization** on that entry. Use **Copy authorization code** beside the code, open **Authorize on GitHub**, verify the app and paste only a code you requested yourself.
5. Choose **Check authorization** in the initiating tracker account. The tracker checks GitHub administrator access, derives the installation and tests read access using a token restricted to that repository. The user token is discarded. No personal access token is needed.
6. Open or edit a test PR, then choose **Refresh** and confirm **Last webhook** updates. A PR without an issue key tests delivery without creating an issue link. An installation suspension, removal or repository deselection disables affected bindings.

### GitLab.com

1. A project administrator creates a **project access token** with `read_api`, a limited lifetime and the minimum project role that can read the target MRs. Start with Reporter for a private test project and verify access on the selected GitLab plan.
2. Enter the full project path such as `group/subgroup/project` and token. The tracker checks the numeric project ID and MR list.
3. In GitLab **Settings → Webhooks**, add the generated URL and secret token. Enable **Merge request events** and TLS verification. Send a test MR event for the destination project or edit an MR.
4. Refresh the tracker. A valid `X-Gitlab-Token` delivery for this project activates the connection. Links use the destination project's local `!iid`, including for contributions from forks.

### Bitbucket Cloud

1. A repository administrator creates a **repository access token** with read access to the repository and pull requests. Use `workspace/repository-slug` and this token in the tracker.
2. Under **Repository settings → Webhooks**, add the generated URL and signing secret. Enable pull request creation, updates, merges and declines (`pullrequest:created`, `pullrequest:updated`, `pullrequest:fulfilled` and `pullrequest:rejected`).
3. Open or edit a PR. The tracker verifies `X-Hub-Signature` over the original bytes and checks the destination repository UUID before activating the connection.

Check token availability on each provider plan before rollout. Use only the scoped token types above. Keep personal credentials out of the tracker. Self-managed GitLab, GitHub Enterprise Server and Bitbucket Data Center are outside this setup.

### AWS CodeCommit

Use one [CloudFormation relay stack](../public/codecommit-relay.yaml) per repository and tracker connection. AWS credentials stay in the customer account. The stack creates an IAM execution role, Lambda function, two EventBridge rules, Secrets Manager secret, DynamoDB table, log group, SQS failure queue and CloudWatch alarm. These resources can incur charges. The deploying account needs permissions for those resources and capacity for one reserved Lambda concurrency slot.

1. In a supported commercial AWS region, obtain the account ID, region, exact repository name and UUID. For example, run `aws codecommit get-repository --region us-east-1 --repository-name mobile-api --query 'repositoryMetadata.[accountId,repositoryName,repositoryId]'` with the appropriate AWS profile. Accepted regions are listed in [the CodeCommit adapter](../server/scm/codecommit.mjs).
2. Enter the four values in the tracker. Download the template from **Finish setup**. Create the stack in that account and region. Use `RepositoryName` and `RepositoryId` from AWS and `WebhookURL` and `WebhookSecret` from the tracker. Use a protected entry method for the secret. Set `AlarmTopicArn` to an existing SNS topic in the same region for notifications. Without the topic, monitor the CloudWatch alarm directly. Acknowledge IAM resource creation.
3. Wait for the scheduled sweep or invoke the stack's **RelayFunction** with an empty JSON object in the Lambda console. The relay verifies the repository with `GetRepository` and sends a signed heartbeat. **Refresh** the tracker and check **Last webhook** and **Last sync**.
4. Create and merge a test PR. Check the console link in that region and the tracker state. The relay calls `GetPullRequest` on the actual target and uses the merge metadata to distinguish a merge from an ordinary close.
5. Check the **FailureQueue** output and alarm. EventBridge and Lambda asynchronous delivery failures go to this queue. After correcting the underlying error, invoke the relay with `{}` to sweep, or with `{"detail":{"pullRequestId":"42"}}` to re-read a specific PR. Verify the result before acknowledging the failed message. Never replay an old signed HTTP body.

The relay serializes invocations, increments a DynamoDB sequence **before** each source read and signs the connection ID, timestamp, sequence and exact body with HMAC-SHA256. It rejects redirects. The Worker checks the signature, five-minute timestamp window, account, region, repository ID, name and increasing sequence. Keep the table and one active sender per connection. If the counter is lost, rotate the connection secret and update the stack before starting a new sequence.

Every five minutes the relay scans up to 20 open requests, 20 due known IDs and 10 closed requests. It keeps separate pagination cursors in AWS. Closed requests last changed before onboarding are excluded from discovery. **Sync now** requests a restart on the next heartbeat. The Worker never calls into the AWS account.

## Operate and recover

| Symptom or change | Action |
| --- | --- |
| Missing panel | Check the signed-in account, active workspace, explicit reader grant, enabled provider, last access check and archive status. Open the issue again after gaining access. |
| Empty panel | Check the destination, complete issue key and current or reserved workspace code. Confirm that the issue exists and the import finished. Check the provider's delivery log, then request a sync. |
| Stale data | Check **Last webhook**, **Last checked**, **Last sync** and the Worker schedule. For AWS inspect the stack, heartbeat and queue. Check for throttling before retrying. |
| Access lost | Check installation selection, repository identity, token expiry and permissions. Restore access and choose **Resume**. For a rename, authorize the new path using the same immutable ID. A different repository needs a new binding and new grants. |
| Rotate a provider credential | Have the new credential ready. Choose **Rotate credentials** or **Restart authorization**. Finish verification and replace the webhook or relay secret at the provider. Confirm the new delivery before revoking the old token. Rotation hides cached links and preserves reader grants after successful verification. Complete it before pending setup expires. |
| Roll the Worker key | Store the old key as `SCM_PREVIOUS_CONNECTION_KEY` before switching `SCM_CONNECTION_KEY`. The Worker re-encrypts credentials on use. Refresh each active binding, including an AWS heartbeat. Resume or rotate inactive credentials before retiring the old key. Retain recovery keys securely for any retained database backup. |
| Temporarily stop sharing | **Pause** hides the repository and cancels in-flight writes. **Resume** requires a fresh check before any metadata is visible. Use the allowlists for a site-wide stop. Manage `SCM_REPOSITORIES` separately. |
| Disconnect | Confirm **Disconnect** to remove the binding, credentials, readers, receipts, cached links and any workflow rules requiring this connection. Remove the provider webhook and revoke its token. For GitHub remove the repository from the installation if no other project needs it. For CodeCommit delete the relay stack after reviewing any failure messages. |
| Archive or restore a project | Archive stops synchronization and clears visibility. Resume connections explicitly after reactivation. Deletion purges integration data. Project exports do not contain connections, credentials or PRs. Reconnect and grant access after a restore. |

The admin list shows the 20 latest configuration changes. It never returns a stored access token or webhook secret. Unfinished initial setups expire automatically. An expired rotation removes the pending secret and keeps the reader list hidden from issue views until a new rotation succeeds. Connection changes use an expected revision. If another administrator changes a connection, refresh before editing again.

### Delivery and capacity

Use the direct POST routes `/api/scm/hooks/github` and `/api/scm/hooks/{gitlab|bitbucket|codecommit}/{connection-id}`. The Worker limits bodies to 1 MiB and uses a per-provider and source-IP rate limit of 240 requests per minute at the edge. A success response also covers duplicates and authenticated events that need no action. Invalid signatures return 401, oversized bodies return 413 and storage failures return 503.

Managed hosted providers commit a receipt and a durable refresh together. Provider delivery IDs are retained as hashes for seven days. Payload-only hashes expire after five minutes. A background read fetches the latest request state from the provider. The Worker retries transient errors with increasing delays and honors provider retry hints. A missing item is hidden while the list endpoint confirms repository access. A confirmed denial hides the connection. Both access checks and cached PRs age out of reads after 24 hours.

The separate five-minute Worker schedule handles up to two repository pages and six PR reads per run. When workflow writes are enabled, the scheduler reserves one PR slot for rule evaluation across projects. The scheduler can exchange two PR reads for one optional review or build refresh, up to two exchanges per run. Hosted imports start with open requests and continue through recently updated pages with five minutes of overlap. A completed scan becomes due again after 15 minutes. Linked active requests are due for individual checks every 15 minutes and finished requests every 12 hours. Large repositories can take multiple cycles. Monitor queue age as more projects connect repositories.

Monitor Worker logs for `SCM delivery`, `SCM reconciliation queued`, `SCM refresh deferred`, `SCM repository scan deferred` and `SCM backlog exceeds ten minutes`. Alert on persistent backlog, repeated access failures and `needs attention` after eight failed attempts. Logs use provider names and opaque IDs. Keep secrets, webhook payloads and private PR content out of support tickets.

## Verify before rollout

1. Run `npm test`, `npm run lint` and `npm run build` on Node 22. Run `node scripts/verify-scm-build.mjs` from the same checkout to exercise all four providers in the packaged Worker with disposable D1 data and simulated provider responses. Validate the AWS template with `cfn-lint public/codecommit-relay.yaml`. The local tests also exercise the embedded Lambda code.
2. Use real, private **staging** repositories. Confirm authorization, signed delivery, initial import, titles and source branches, fork destinations, edits, close, reopen where supported, and merge. Check one granted member, one ungranted administrator and a different project with the same issue number.
3. Drop a delivery and confirm recovery. Exercise token rotation, access loss, disconnect during a refresh, archive, reactivation and AWS stack removal. Verify alert delivery, role scope and console URLs in each selected region.
4. Pilot one provider and one workspace at a time. Measure actual delivery-to-visibility latency and queue age for at least 48 hours before expanding. Disable the relevant allowlist entry and stop the provider hook or AWS rules if verification fails. Keep the additive database migrations in place.
