# Reviews and build checks on issues

An issue’s **Development** panel can show the review count and build results for each linked pull request or merge request. For example, one change might have two approvals and a failed check while a second change is still waiting for review. Each has its own short commit ID and last verification time. Follow the review or build link for provider details.

These summaries are read-only by default. Project administrators can separately configure [repository workflows](repository-workflows.md) to suggest a status change, check deployments or enable automatic updates.

## Enable a pilot

1. Set up a [managed repository connection](repository-connections.md) with a private test repository. Apply migrations through `0055_scm_workflows.sql` in order before deploying the Worker, then release the frontend. Existing grants continue to cover basic PR information. Both new capabilities start off. Legacy `SCM_REPOSITORIES` entries support basic links only.
2. The site owner can set `SCM_SIGNALS` to `reviews`, `checks`, `reviews,checks` or the empty string. Omitting the setting allows both options. An empty string hides both summaries and stops their new reads. Use `SCM_WORKSPACES` and `SCM_PROVIDERS` to restrict the pilot. Site limits apply on every issue read.
3. Grant the provider read permissions and select the events in the table below. Deploy the Worker before upgrading a CodeCommit stack. Use separate apps, keys and test projects for staging.
4. In **Project settings → Repository connections**, review **Readers** with the repository owner. Include permission to copy source commit IDs, vote counts, review decisions and CI results into the tracker. Anyone selected may read that copy even if the provider denies them access to its own site.
5. Open **Reviews and build checks**. Choose either or both permissions, confirm owner approval and choose **Save permissions**. Changing the selection clears the confirmation. Adding readers requires approval for the expanded data. Removing a capability immediately clears its summaries.
6. Open a linked issue as a reader. The first hosted refresh starts with one existing PR. Scheduled work handles the others. Use **Refresh** in project settings to check for missing permissions or repeated failures. An administrator without a reader grant sees connection health only.

## Provider permissions and events

| Provider | Reviews | Build checks |
| --- | --- | --- |
| GitHub.com | Keep GitHub App **Pull requests** read permission. Subscribe to **Pull request reviews** and keep **Pull requests** enabled. | Grant **Checks** and **Commit statuses** read access. Subscribe to **Check run**, **Check suite** and **Status**. Have the installation owner accept the updated permissions. CI requests use a separate installation token limited to one repository. |
| GitLab.com | A project token with `read_api` must be able to read the MR and its approvals. Enable merge request events. Detailed approval rules depend on project plan and permissions. | Enable pipeline and job events. Verify read access to the destination project’s MR pipelines and jobs. Pipelines for unrelated forks or synthetic merge commits do not establish the result of the source commit. |
| Bitbucket Cloud | Keep repository and pull request read scopes. Enable approvals, removed approvals and requests for changes, including their removal, alongside the existing pull request events. | Enable commit status creation and updates. Commit statuses use repository read access. Optional Pipelines reads additionally require pipeline read permission and `SCM_BITBUCKET_PIPELINES=true` on the Worker. |
| AWS CodeCommit | Update the [relay stack](../public/codecommit-relay.yaml) with `EnableReviews=true` to grant `GetPullRequestApprovalStates` and `EvaluatePullRequestApprovalRules` on this repository. | Set `CodeBuildProject` to a single CodeBuild project in the repository’s account and region. The stack grants `ListBuildsForProject` and `BatchGetBuilds` for that project. Leave it blank to skip CodeBuild. |

Keep using the webhook URLs and secrets in the [connection guide](repository-connections.md). Review or CI events only schedule authenticated reads. The tracker ignores an event for an unknown binding or an unrelated commit. Multiple PRs on the same repository and commit can share a build. Each PR has its own review history.

### AWS setup

The version 2 relay asks the Worker which capabilities are approved on each heartbeat. It reads only capabilities also enabled in the stack. The signed response uses the source commit, PR revision-specific approval calls, the settings revision and the increasing delivery sequence. The Worker accepts version 1 relays for basic PRs and marks missing optional data unavailable.

Use CodeCommit as the CodeBuild project’s primary source with its standard regional HTTPS clone URL. The relay examines the most recent page of up to 100 builds once per invocation. It verifies the project, repository URL and resolved source revision. An unmapped revision stays unavailable. CodePipeline artifacts, secondary sources and arbitrary build URLs are outside this mapping. The relay runs on PR changes and its existing five-minute sweep. A build alone can take until a later sweep to appear.

## How to interpret results

- **Approvals** counts reviewers. On GitHub the latest decisive vote per reviewer wins. Comments leave the previous decision in place, dismissals clear it and votes on older commits do not count toward the current commit. GitLab and Bitbucket report current provider decisions after verifying the head. CodeCommit evaluates the requested PR revision.
- **Required** appears when a provider supplies an unambiguous threshold or a set of blocking jobs. A GitLab reviewer may satisfy multiple rules, so the tracker avoids adding overlapping thresholds. Review counts and successful runs alone cannot establish permission to merge.
- **Passed**, **Failed**, **In progress**, **Skipped** and **Cancelled** describe the retrieved checks. A blank result set is **No result**. GitHub opens a check suite for every installed app that can write checks. A queued suite without any runs is ignored, except for GitHub Actions. A permission failure, mismatched revision or incomplete provider response is **Unavailable**. A delayed verification can display **Out of date**. The issue remains editable throughout.
- Provider links use the connected destination and approved host. Summary storage excludes reviewer names, review bodies, job logs, build environment variables, diffs and raw payloads. Tracker API tokens, project exports, AI requests, emails and search do not include these summaries.

## Recovery and release checks

**Waiting for sync** means the tracker has not verified that result for the current commit yet. It can appear even when the pull request itself has a recent **Last checked** time. The scheduler runs every five minutes and uses spare capacity to check new commits in the same run. Busy queues and provider retry windows can take longer.

For GitHub, GitLab or Bitbucket, an administrator can choose **Sync now** in **Repository connections**. This advances the import and runs up to two due review or build checks for that connection, even if no pull request changed. **Refresh** only reloads the connection status. **Last sync** records the completed repository scan, which can finish before individual checks.

Hosted updates use bounded pages, separate leases and retry windows for reviews and CI. The scheduler reserves capacity for pending PR reads. A trigger for a new commit replaces older results, and an obsolete response cannot overwrite a newer lease. On a temporary error, wait for the scheduled retry. On a permission error, verify the app installation, token scopes or stack settings before retrying. Repeated failures appear in repository settings. Monitor `SCM signal deferred`, `SCM signal needs attention` and `SCM signal backlog exceeds ten minutes` in Worker logs.

The hosted scheduler rechecks open requests every 15 minutes and closed ones every 12 hours, subject to queue capacity. Results become stale after an hour on open requests or 24 hours on closed requests. Refresh errors can hide them sooner. A PR itself disappears when its last verification is more than 24 hours old.

Set `SCM_SIGNAL_METRICS=true` to measure the pilot. The Worker logs `SCM signal metrics` for hosted reads with provider, capability, outcome, outbound request count (including token requests), duration and milliseconds past the scheduled retry or refresh time. Immediate reads report zero queue delay. `SCM development read` records the duration of the issue panel’s database query. These measurements omit repository names, commit IDs, reader identities and credentials. Use CloudWatch for the AWS relay. Time a test event from delivery to display separately to include the browser’s refresh interval.

Use `npm test`, `npm run lint`, `npm run build` and `node scripts/verify-scm-build.mjs` on Node 22. Check the AWS stack with `cfn-lint public/codecommit-relay.yaml`. The automated checks use simulated providers. Before enabling more workspaces, perform the following checks with private staging repositories.

| Exercise | Expected result |
| --- | --- |
| Enable reviews only, then add CI | Existing links keep working throughout. Unauthorized readers see no extra fields. |
| Approve, withdraw and push a new commit | The next verification reflects the current decision. A delayed old result cannot make the new commit pass. |
| Fail, cancel and rerun a build | Only verified results for the current source appear. A missing result never appears green. |
| Drop a delivery or throttle one endpoint | A scheduled read repairs the summary. Other capabilities and issue editing stay available. |
| Revoke a grant or pause while a read is pending | No private data returns after revocation. Disconnect deletes the associated summaries. |
| Upgrade and remove an AWS stack | Check IAM scope, missed-event recovery, failure queue and alarm delivery. Verify the links in the chosen region. |

Measure API request volume, oldest queued read, delivery-to-visible latency and issue read latency for each pilot. Reduce the pilot size if the queue grows. To roll back an individual repository, clear its checkboxes and save. For an immediate site-wide stop, set `SCM_SIGNALS` to the empty string, disable optional webhook events and remove optional AWS permissions. Keep the additive migration in place.
