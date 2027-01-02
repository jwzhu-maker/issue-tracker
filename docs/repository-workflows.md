# Repository workflows and release tracking

A project can suggest moving an issue to **Fixed** when every selected repository has a linked change and all those changes have merged into an approved branch. A release rule can also require a verified deployment of each change to staging or production. Projects that call their resolution **Completed** use that label in the tracker.

New connections have no workflow approval. Projects start with status changes disabled. Existing PR links, review counts and build results work independently.

## Try a private suggestion

1. Apply migrations through `0065_workflow_assignees.sql` in order. Release the Worker, then the frontend. Update the [AWS relay](../public/codecommit-relay.yaml) for CodeCommit. Keep staging installations, test projects and credentials separate.
2. Sign in as an administrator **in the target project**. Set up [repository connections](repository-connections.md), including the approved readers. Add yourself as a reader if you will preview rules. Enable [reviews and build checks](reviews-and-checks.md) according to the rule you plan to test.
3. Open **Project settings → Repository workflows → Repository permissions**. Select the repository. With its owner's approval, confirm the additional sharing and choose **Save permissions**. For the first test, leave disclosure and status changes off. Repeat for each repository. Allow time for the scheduled refresh or update a test PR to trigger a read.
4. Under **New rule**, enter a name such as *All changes merged*. Choose the repositories, enter `main`, keep **Merged**, select the project's resolution status, and require passing checks. Leave **Suggestions only** selected.
5. Choose **Preview rule**. Review the reasons for up to ten recently checked linked issues. Preview does not update issues, create a rule or send notifications. Editing the rule clears the preview. Choose **Save rule** when the scope looks right.
6. Open a linked issue as a reader of **every** selected repository. **Development → Workflow suggestions** explains what matched and any remaining blockers. Test a member with only one grant as well. That member can see the permitted PRs but receives no cross-repository suggestion.

### Which changes count?

- Each selected repository needs at least one linked PR or MR. Every linked change in those repositories counts, including entries outside the current Development page. Unselected repositories are outside the rule. Start with all repositories required to finish the work.
- A draft, open or declined request blocks the rule. Destination branches are exact, case-sensitive names separated by commas. The source branch or title links the issue. The destination branch determines eligibility.
- A minimum of zero approvals removes the numeric threshold. A positive minimum requires a current approved review summary on every head. **Require passing checks** needs a successful build summary on that exact head. Unknown, stale, incomplete or unavailable required results block action. When the checkbox is selected, automatic mode waits for every reported job to pass. Clear it to ignore failed, missing, pending or stale build results. Enabled reviews still apply, including outstanding requests for changes.
- Leave **Starting statuses** empty to consider all allowed earlier statuses. Use **Filters and exclusions** to restrict starting statuses or exclude comma-separated issue numbers and exact work area names. A forward move must respect the project's current order and handoff permissions. Closing and ordinary reopening remain manual.
- A staging or production trigger requires a verified success for the mapped environment on every change. A rollback blocks pending suggestions. A later push, rollback or manual edit can flag an applied decision for human review. The tracker never automatically reopens the issue.
- A project can store eight rules, including paused rules. Each rule can select up to 12 repositories and 16 destination branches. More than 64 linked changes in scope requires manual review.

## Choose who gets the issue

**Target assigned to** applies with **Target status** in both suggestion and automatic modes. The default, **Keep current assignee**, leaves the assignment unchanged, including for rules saved before this option was added.

- Choose **Issue reporter** to return a fix to the tester or other member who filed the issue.
- Choose **PR author** to assign work to the developer who opened the pull request. Enter their GitHub or GitLab username without the @ sign and choose their project account. Use **Add author** for additional developers. Usernames are case-insensitive and specific to the provider. Update these mappings when usernames change. Bitbucket and CodeCommit provide display names or aliases, so this option requires GitHub or GitLab repositories.

Preview shows the member who would receive each eligible issue. If any author is unmapped, linked changes point to different members, or the chosen person is unavailable in this project, the rule skips both changes. A reassignment appears in issue history and uses the member's normal notification preferences. Public history shows the member’s name in the project and omits repository usernames.

## Shared changes and undo

A shared status change reveals progress to everyone who can read the issue. Normal issue activity, counts, digests and exports can reflect the new status. The public activity entry identifies the acting account, the workflow rule number and revision, and whether a member or automation made the change. It contains the resolution note. **Keep repository names, PR titles, commit IDs and deployment details out of public notes.**

1. Obtain the owner's approval for that disclosure on each repository. Select **Allow shared status changes and normal issue notifications**, confirm approval and save. Policy replacement clears prior deployment evidence and rotates any signing key. Update deployment jobs, wait for fresh evidence, then preview and save affected rules again.
2. Choose **Enable status changes** for the project. An eligible member can choose **Review suggestion**, supply a resolution note for Fixed or Completed and choose **Apply suggestion**. The project handoff rule still applies. **Dismiss suggestion** dismisses that set of changes for all readers without changing the issue.
3. The acting member or an authorized administrator can choose **Undo status change** while the resulting issue version is current. Undo restores the previous status and build. If the rule changed the assignee, undo also restores the previous assignment, including an unassigned issue. A previous assignee must still be an active project member. History retains both changes. It requires current reader grants, disclosure, write access and permission to move back. A paused rule still permits a safe undo. Intervening edits require a normal manual decision.

Under **Repository workflows → Recent changes**, an authorized administrator can see rule versions, approvals, actors, skips and reasons. The restricted log stores the triggering evidence fingerprint separately from public activity. A competing edit, provider refresh or grant change cancels an in-flight write. The issue change, history entries and audit record commit in one database transaction. Replaying the same change set cannot apply a second transition under that rule.

## Deployment evidence

In **Repository permissions**, enter exact environment names such as `qa-east` for **Staging** and `live` for **Production**. Leave unused mappings blank. Names must differ. A merge alone cannot establish deployment. Only an authenticated event for this connection, a mapped environment and the full current head or merge commit of a linked change qualifies.

| Provider | Setup and evidence |
| --- | --- |
| GitHub.com | Give the GitHub App read access to **Deployments** and subscribe to **Deployment status**. Have the installation owner accept the new permissions. The Worker verifies the existing App webhook signature, installation, repository, environment and deployment SHA. |
| GitLab.com | Enable **Deployment events** on the existing project webhook. The project token must read deployments. The Worker authenticates the hook and reads the deployment by ID from that project to obtain the full SHA, environment and status. |
| Bitbucket Cloud | Use the signed job below after the pipeline verifies the actual deployed revision, for example `BITBUCKET_COMMIT` when the deployed artifact was built from that commit. |
| AWS CodeCommit | Update the relay so it sends the destination branch and available merge commit. Use the signed job from a trusted release step. Pass a validated source revision, for example `CODEBUILD_RESOLVED_SOURCE_VERSION` only when it identifies the artifact actually deployed. A CodeBuild success by itself is build evidence. |

All four providers can use the signed job. Use it for explicit **Rolled back** events when the provider reports only an inactive deployment or a deployment of an older release. Send the revision **being rolled back**. The tracker keeps the latest event per linked change and environment. It handles retries and older events, and a tie favors failure or rollback over success. An event for an unlinked or unknown revision is ignored. If delivery preceded PR synchronization, resend the original event after the link appears.

### Signed deployment job

Set `SCM_WEBHOOK_ORIGIN` to the Worker's HTTPS origin. In repository permissions choose **Generate a signing key for a deployment job**. Save the URL and one-time signing key in the release system. The signing key authorizes deployment evidence for this one repository. Keep it in a protected secret store and run the [Node 22 example](../scripts/report-scm-deployment.mjs) only from a trusted, protected release job. Avoid exposing the key to PR builds, fork-controlled scripts, shell tracing or logs.

| Job environment variable | Value |
| --- | --- |
| `SCM_RELEASE_URL` | Generated Worker URL ending in `/api/scm/hooks/release/<connection-id>` |
| `SCM_RELEASE_SIGNING_KEY` | One-time secret exactly as displayed |
| `SCM_RELEASE_ID` | Stable event ID, unique for each status update, including rollbacks |
| `SCM_RELEASE_ENVIRONMENT` | Exact name configured on this connection |
| `SCM_RELEASE_SOURCE` | Full deployed commit ID, 40 or 64 hexadecimal characters |
| `SCM_RELEASE_OUTCOME` | `pending`, `deployed`, `failed`, `inactive` or `rolled_back` |
| `SCM_RELEASE_OCCURRED` | Original event time in Unix milliseconds |

Run `node scripts/report-scm-deployment.mjs`. Retry network failures, rate limits and temporary server errors with the same event ID, occurrence time and payload. The example signs a fresh transport timestamp for each attempt. HTTP 202 acknowledges receipt, including duplicates and unmatched events. Verify the expected environment, short revision and outcome on the linked issue.

Other senders can POST UTF-8 JSON containing `version: 1`, `id`, `environment`, `source`, `outcome` and `occurred`. Set `x-scm-time` to Unix seconds within five minutes of the Worker clock. Set `x-scm-signature` to `sha256=` followed by the lowercase hexadecimal HMAC-SHA256 of `connection-id + "\n" + x-scm-time + "\n" + exact request body`, using the displayed key as UTF-8 text. Keep this key separate from PR webhook secrets. During site key rollover, verify each signed job while `SCM_PREVIOUS_CONNECTION_KEY` is available so that its stored key can be re-encrypted.

## Personal updates

In **Settings → Development updates**, choose review requests, failed checks or verified deployments, then choose **Save updates**. The default filter covers issues you reported or are assigned to. Clear that filter to include other issues you can read. Clear all topics to unsubscribe. Quiet hours use the selected time zone, can cross midnight, and are disabled when both times match.

Updates appear privately on **Overview** in a signed-in browser. The panel checks again on focus and every minute while visible. It displays up to 20 current results, grouped by issue and outcome. **Mark shown as read** acknowledges only those results. Newer outcomes remain unread. Live access checks suppress revoked grants, expired data and archived workspaces. No private PR data is emailed or sent to shared channels.

Review requests describe the linked PR. They do not indicate who was asked to review it. The tracker stores no mapping of external reviewer identities. GitHub, GitLab and Bitbucket can provide a pending review request. The CodeCommit relay provides approval counts and rule evaluation. Only current, verified review requests are shown.

## Rollout controls

| Control | Behavior |
| --- | --- |
| `SCM_WORKFLOWS=false` | Site stop for workflow evaluation, deployment intake and summaries. Existing PR links and separately enabled review and build summaries remain available. Recheck evidence after restoring service. |
| `SCM_WORKFLOW_WRITES=false` | Site stop for shared workflow decisions, including undo. Private previews and suggestions remain available. |
| `SCM_AUTOMATION_WORKSPACE` | Leave unset for manual decisions only. Set one permanent workspace code, such as `issue-tracker`, to allow the automatic pilot there. A list of codes does not enable multiple pilots. |
| **Pause status changes** | Stop project writes and clear queued automation. Re-enabling starts a fresh trigger window. |
| **Pause** on a rule | Stop matching this rule. Edit, preview and save to resume it. |
| **Revoke approval** | Remove the repository's extra workflow metadata, release history and signing key. Keep its basic PR connection. |
| **Disconnect** | Remove every rule that depends on that connection, including paused rules. Reconnecting requires a fresh rule and approval. Use **Pause** for temporary interruptions. |
| Connection or provider controls | Pause a connection or use `SCM_PROVIDERS` and `SCM_WORKSPACES` to disable the corresponding integration. Pausing, replacing credentials, losing access or archiving requires fresh workflow approval. |

### Pilot automatic changes

Start with a private staging project. First verify suggestions and authorized apply and undo. Enable the named pilot and project writes, approve disclosure, enable any required review and build permissions, and edit the rule. Choose **Automatic**, supply a public note for resolution, preview, and explicitly authorize future matches. The scheduler acts with the saving administrator's current permissions and reader grants. Losing administrator access invalidates that account's approvals and pauses its automatic rules.

For the built-in Issue tracker project, migration 0063 changes the permanent key to `issue-tracker` and reserves `uat` for old links. It also records the site owner's one-time approval of the existing `auto-update-issue-status` rule if the reviewed revisions and permissions still match. Migration 0064 covers the same approval when the project's manual handoff restriction is off. It leaves the manual setting unchanged. Fresh installations get no automatic rule. Only this grant allows the scheduler to mark issues Fixed after a merge to `main` regardless of assignee. Manual changes still follow the project's handoff rule. The owner can clear **Allow automatic fixes regardless of assignee** when saving the rule. Clearing it or switching to suggestions removes the grant. Pause the rule to temporarily stop it without removing the grant.

Only fresh events after the rule, project switch and latest issue edit can trigger an automatic move. If someone edits the issue while a PR is open, a later merge automatically reevaluates the latest issue version, even if an earlier PR update is still queued. An edit at or after the merge takes precedence, including when the merge notification arrives late.

For providers without a trusted merge time, the tracker needs to observe an open-to-merged transition. An initial import of old merges cannot start automation. The five-minute SCM schedule evaluates up to three queued issues per invocation. For the enabled project, accepted GitHub pull request deliveries can also wake evaluation after a provider refresh. Version and session reads can run a smaller fallback pass once per five-minute slot if the schedule is delayed. It checks discovery, recent repository verification, PRs and required signals. Inputs for automation must be verified within an hour. A recent trigger queues a fresh read for older changes and their required checks, including changes from earlier merges in other repositories. The issue stays put while the scheduler or AWS relay catches up. Existing provider backoff still applies. Overlapping eligible automatic rules are skipped for review.

Before expanding the pilot, test the following with private repositories.

1. Link an issue across two providers. Merge just one change, fail and retry a check, and verify the status does not move early.
2. Deliver duplicate and reordered releases, including a rollback. Confirm one public status event per successful move and an explanation for each skipped action.
3. Edit the issue during processing. Revoke a reader grant and deactivate an approving administrator. Confirm the intervening changes win and private details disappear.
4. Pause the rule and undo one unchanged issue. Make another edit and verify undo is unavailable. Stop project writes, check the queue and audit history, then test site and provider stops separately.
5. Monitor provider delivery times, scheduled backlog, skipped decisions and failed reads. If results are unexpected, stop writes, pause the affected rules and investigate before enabling them again. Keep the additive migration. Previously shared status events remain in issue history.

### Verify a merge with a failed check

1. Use a dedicated **Open** test issue. Copy its issue key into the title of a small pull request targeting the rule's destination branch. Leave **Require passing checks** off for this test.
2. Confirm **Development** shows that PR as open and the issue is still **Open**. Record the head commit and the failed check on that same commit. If no check failed, the test only covers an ordinary merge.
3. Merge only if repository policy permits it. Leave the issue untouched while the tracker refreshes. Confirm **Fixed** appears once in issue history with the configured resolution note and a corresponding automatic action in **Repository workflows → Recent changes**.

Local verification uses `npm test`, `npm run lint`, `npm run build`, `node scripts/build-vercel.mjs` and `node scripts/verify-scm-build.mjs`. The packaged Worker test runs in Miniflare with disposable D1 storage and simulated providers. Validate the relay with `cfn-lint public/codecommit-relay.yaml`.
