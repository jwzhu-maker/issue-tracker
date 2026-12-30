# Reconcile the Sites source after a Git history change

Keep the last successful deployment live. Work in separate, disposable checkouts.
Never push the old Sites history to GitHub. A merge can make removed author
information and earlier file versions reachable from the public branch again.

## Recover a shallow checkout

If the Sites helper cannot resolve `FETCH_HEAD`, compare the advertised
`refs/heads/main` with the last successfully published Sites source SHA.
If they differ, investigate pending saves or deployments before proceeding.
An empty `FETCH_HEAD` by itself does not identify the cause.

When Git reports that shallow roots cannot be updated, repeat the fetch in
the fresh, empty Sites checkout with the same scoped authentication and
`--update-shallow`. The following commands assume an authenticated Git
transport and a credential-free remote URL. Never put a token in a URL,
command line, file or log.

```sh
git fetch --no-tags --update-shallow "$SITES_REMOTE" refs/heads/main:refs/remotes/sites/main &&
  test "$(git rev-parse --verify 'refs/remotes/sites/main^{commit}')" = "$PUBLISHED_SHA" &&
  git switch --no-track -c main refs/remotes/sites/main
```

Stop on any error. Reopen this checkout with the native Sites helper and verify
its project ID, source SHA and clean worktree. This fetch only records the
shallow boundary locally. Continue the normal release only when a fast-forward
to the verified GitHub commit succeeds. Missing history can make an ancestry
check inconclusive. Confirm the relationship using full history before
diagnosing divergence.

## Compare snapshots when the histories diverge

From a clean, full GitHub checkout at the verified `main` SHA, run:

```sh
node scripts/plan-sites-reconciliation.mjs "$SITES_DIR" "$PUBLISHED_SHA" "$MAIN_SHA"
```

Use the absolute path of the recovered Sites checkout and the full SHAs from
the successful Sites deployment and GitHub. The command reads both local
repositories independently. It looks for exactly one first-parent commit on
GitHub with the same root tree as the published source, including tracked file
modes and the hosting manifest. It lists changes from that commit to the
target. A missing or repeated match requires manual review.

Report the conflict and stop the release even if the comparison succeeds.
Do not use a tree match to override the build SHA, skip tests or mark a
version as published.

## One-time owner decision

Review the matching GitHub commit, the subsequent file changes and any
Sites-only work. If the history change was intentional, the proposed repair
is to realign only the linked Sites source branch to the **matching historical
GitHub commit**, keeping the published version unchanged. This is a
non-fast-forward operation and requires separate owner approval. It is outside
the hourly release process.

Before any approved repair, retain a private recovery copy of the old source
and confirm the project, bindings, audience and environment will be preserved.
Require the provider to check the expected old branch tip atomically and
prevent publication during the repair. If either safeguard is unavailable,
stop and contact Sites support. Never overwrite a moved branch.

Afterward, verify the remote tip in a fresh Sites checkout and check that
the live deployment is still the previous release. Recheck GitHub and Vercel
and resume the [normal release](../README.md#hourly-backend-release) from
the realigned source tip. Compare the full published and target SHAs until
the new deployment and both live version checks succeed.
