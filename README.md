# Issue tracker

A multi-project issue tracker with reporter and administrator sign-in, issue history, testing statistics, image evidence, and on-demand video playback. The web app runs on a Cloudflare Worker through Sites. D1 stores accounts, tickets, sessions, and events. R2 stores attachment bytes.

## Start using the site

- Existing UAT links, accounts and issue numbers keep working. The original UAT administrator is the site owner. Under **Administration → Site management → Create workspace**, enter a project name, a unique code, and credentials for its first project administrator. The directory provides separate reporter and administrator links for each project. The site owner can open `/admin?create=workspace` directly. In the directory, **Manage project-admins** lets the owner add, block or unblock a project-admin, or reset their password. Blocking or resetting revokes that account’s sessions. Each new workspace and its first administrator are created together.
- Each project has three project-admin slots, including its first administrator. That administrator can open **User management**, choose an approved, active reporter and select **Make project-admin**. The reporter keeps their account and issue history and signs in again. Owner-created and blocked project administrators also use slots. The site owner can free one under **Site management → Manage project-admins → Return to reporter** for an additional administrator.
- In the built-in UAT workspace, the site owner occupies the first slot. From **User management** at `/admin`, the owner can select **Make project-admin** or **Return to reporter** beside a user. UAT project-admins can manage UAT issues and reporters. Only the site owner can assign these roles, create workspaces, or manage another project’s administrators.
- In **Site management → Workspace settings**, the owner can rename a project, set its total attachment quota (blank means unlimited), and change its per-video limit from 1 to 32 MiB. The combined submission limit is the larger of 24 MiB and the video limit. **Clean up files** lists attachments by size and asks for confirmation before removing the selected file from storage. Its issue and history are retained. These controls also cover the original UAT workspace, whose name is fixed.
- Share `/projects/mobile-app/login` with that project’s testers and `/projects/mobile-app/admin` with its administrator (substitute your code). The sign-in screen also offers **Open another workspace**. A reporter selects **Request reporter access**. The project administrator approves the request in **User management**. Reporters added directly by that administrator already have approval. **Invite reporters** provides a copyable sign-in link to share. Older query-string sign-in links also work.
- Project administrators can select **Export statistics** on **Overview** or **User management**. **Download Excel** opens a formatted summary and a second worksheet of numeric issue counts. **Download CSV** produces the same detail rows in UTF-8 with a project code, name and UTC snapshot, ready for Excel’s **Data → From Text/CSV** importer. Each issue contributes to one status and priority combination. Both formats cover all current issues, independently of the activity chart’s date range.
- Each project has independent accounts, passwords, approval and blocking, including when an email address belongs to several projects. Cookies and API tokens are workspace-specific. Workspace issue numbers start at 001, and ticket lists, attachments, history, statistics, storage estimates and exports are restricted to that workspace.
- Open `/admin` and choose **First-time administrator setup**. Use the private setup key supplied to the owner. Create your own administrator name, email, and password. Setup succeeds only while the UAT workspace has no administrator.
- Under **User management**, add reporters or block and unblock accounts. Blocking invalidates active browser sessions and API tokens.
- Signed-out visitors see fictional sample issues. Project links prompt for sign-in. Each newly created project starts with an empty issue list.

## Reporting

A ticket includes a title, description, module, priority, reporter, creation date, and status history. Reports start **Open**. The other statuses are **In progress**, **Fixed**, and **Closed**. A tester can move a ticket back to Open after retesting. Under **All issues** or **My reports**, search titles, descriptions, issue numbers, modules, reporters, and assignees. Combine status and priority filters with **Assigned to me** or **Unassigned**. Sort by creation date, recent updates, or highest priority. **Show more issues** expands long result sets.

Open an issue and choose **Add comment** to discuss it. Project administrators can use **Edit triage** to change priority, assign an active workspace member, or clear an assignment. The activity history records the author and changes. **Share issue** provides a link that opens the ticket after workspace sign-in.

By default, drop or choose up to 10 files per submission, 24 MiB combined. PNG, JPEG and WebP display as images. MP4 and WebM videos default to 20 MiB each. Other files can be up to 5 MB each and download as attachments. Fixed and Closed updates can append evidence, including to a ticket already in that status. The original attachments remain available. Each batch is linked to its activity entry. The browser loads videos on demand. Attachments require an active account.

## AI and developer API

The **API access** screen documents the endpoints. Use a dedicated reporter account for a coding tool. POST JSON to `/api/v2/login?workspace=YOUR_PROJECT_CODE` with `identity`, `password`, and `api: true`. Send the returned token in the Authorization bearer header. Subsequent requests use the token’s workspace. An explicit different workspace is rejected. Omitting the workspace at sign-in selects the original UAT project. Tokens expire after 24 hours and can be revoked with POST `/api/logout`.

GET `/api/issues` lists tickets. The optional `status` query filters them. Older clients can still send `New` in a filter or status update. The API treats it as `Open` and returns `Open` for either label. GET `/api/issues/{id}` returns details, file references and history. POST `/api/issues` accepts JSON, or multipart form data with repeated `files` fields. PATCH `/api/issues/{id}` accepts a status and current integer version. Each transition to Fixed also requires a nonblank `comment` (up to 4,000 characters) explaining the fix or its cause. The comment is recorded in that status change’s history entry. For resolution evidence, send multipart PATCH with status, version, optional fix comment and repeated files fields. Entering Fixed still requires the comment. On HTTP 409, read the ticket again before deciding whether to update it.

For paginated issue lists, supply `limit` from 1 to 100. The response contains `items` in descending workspace issue-number order and `nextBefore`. Pass that value as `before` on the next request until it is null. Omitting pagination retains the existing array response. GET `/api/activity?days=30` returns daily resolution counts in UTC and also accepts 7 or 14 days. Comments, evidence, and closing an already fixed issue do not add resolutions.

POST `/api/issues/{id}/comments` with `version` and a nonblank `comment` of up to 4,000 characters. Administrators can PATCH `/api/issues/{id}/triage` with `version`, `priority`, and `assignee_id` (an active workspace user ID or null). Both operations participate in the same version check as status changes.

The tracker records work. A coding agent needs its own authorized source checkout and test runner to implement and verify software fixes. Give it this site's base URL and credentials through its secret store.

## Account and deployment security

Use **Account security** to change your password or **Sign out everywhere** to revoke every browser session and bearer token for the current workspace account. API clients can POST `currentPassword` and `password` to `/api/account/password`, or POST `/api/account/logout-all`. Sign in again after either operation. New passwords preserve leading and trailing spaces. Existing accounts keep their original password matching until rotation.

The public sign-in, registration, and setup endpoints share a limit of 60 attempts per source IP in ten minutes across projects. Sign-in also limits consecutive attempts per account to 20 in ten minutes. The Worker uses Cloudflare’s connecting IP. A reverse proxy can cause multiple people to share this limit. Password changes allow ten attempts per account in ten minutes. Issue writes allow 120 attempts per account in ten minutes, and uploads allow 128 MiB of attempted attachment bytes per account per hour. A 429 response includes `Retry-After` in seconds. Each counter expires automatically.

Browser mutations use the request origin or the configured `TRUSTED_FRONTEND_ORIGIN`. For scripts, use a workspace bearer token. Cookie clients must send their actual trusted origin for writes. Production HTML loads local scripts under a Content Security Policy and restricts framing to the same origin and ChatGPT. Keep the R2 bucket private so file access goes through the authenticated API. The preview server excludes local Worker secrets and storage from file serving.

Apply migrations through `0006_workspace_limits.sql` in order before releasing this Worker. Migration 0005 relabels existing New tickets as Open while preserving issue versions, timestamps, and activity records. Run `npm audit --omit=dev` for runtime dependencies and `npm audit` for the full toolchain. The build and lint toolchain pins the reviewed `@ryotsu/picomatch@4.0.7-a` fork for CVE-2026-112366. Its parser removes redundant repetition when compiling a wildcard segment. The lockfile pins the tarball integrity, and the tooling tests check the compiler resolved by each consumer. Revisit the override once upstream publishes a fixed release. npm overrides cover separately installed packages. Next.js and Cloudflare tooling also bundle matcher code, so keep build and lint patterns under repository control. Tracker searches use literal text and production page routes are fixed. [Advisory](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) · [Patch source](https://github.com/ryotsu-kankichi/secured-picomatch/tree/3ab5a7627d480259e3d9ca67fbc14c125d374f0e)

## Test coverage

Run `npm run test:coverage` to measure statements, branches, functions and lines in the JavaScript under `public/` and `server/`. The command writes separate HTML and JSON reports under `coverage/unit/` and `coverage/combined/`. The unit report includes the DOM form tests and API handlers with stubbed storage. The combined report also includes the API as executed in the disposable Worker against D1 and R2. Framework entry points, hosting configuration and migrations are outside the percentage calculation. The integration suite exercises the migrations.

## Local development

Use Node.js 22.13 or later and install the locked dependencies with `npm run install:ci`. Set up the Sites portable execution profile if this is a fresh checkout. To configure administrator setup, put the SHA-256 hex digest of a private, randomly generated setup key into `ADMIN_SETUP_HASH` in the ignored `.dev.vars` file. For hosted environments, configure that value as a Site secret.

Build with `npm run build`. Apply each SQL file in `drizzle/` in order to a fresh local database using the following command, substituting the migration filename as needed.

```sh
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_mature_ultimo.sql
npm run start -- --port 8787
```

The local database is separate from production. Run `npm test` for the unit and form tests plus API integration checks with disposable D1 and R2 stores. The new frontend uses `/api/v2/` so a preview or rolling deployment cannot send project requests to the older single-workspace API. Existing API clients can continue using `/api/`.

The Sites publishing workflow builds and deploys the Worker, applies database migrations, and binds D1 and R2. Moving this version to Vercel or AWS requires adapting the database and object-storage calls to the chosen services.


## Shared Vercel frontend

Pushes to `jwzhu-maker/issue-tracker` on `main` trigger Vercel to run the unit, form and API integration tests, including workspace isolation and resolution uploads with disposable D1 and R2 storage before publishing the frontend. Requests under `/api` go to the existing Sites API. Both domains use the same tickets, database and attachments. Each domain has its own login cookie.

### Hourly backend release

The Sites task checks the current GitHub `main` commit and the corresponding Vercel production deployment. Use the full commit SHA throughout. If that SHA is already live on Sites, finish without building. If Vercel is still building or its tests failed, retain the last successful backend and check again on the next run.

For a new ready commit, check out that exact revision from the connected private GitHub repository in a clean directory. Open the linked Sites project using its source workflow and a fresh scoped source credential. Fast-forward its checkout to the verified GitHub commit. If the histories diverge, report the conflict. Preserve the existing project ID, audience, D1 and R2 bindings and hosted environment. Run the locked install, API and estimate tests, and the Sites production build. Recheck the GitHub head before publication. Save and publish the matching archive using the native Sites tools, wait for a successful deployment, then smoke-test the anonymous session endpoint on the Sites and Vercel URLs. If a matching version or deployment already exists, resume it. Keep credentials out of the repository and run reports.

When packaging a standalone Worker build, run `npm run build` and `bash scripts/package-sites.sh` from the release checkout. The script checks the built D1 migration directory and journal against the source, then writes the archive under `outputs/`. After publishing a schema change, verify the expected columns in the hosted D1 binding.

The Sites environment variable TRUSTED_FRONTEND_ORIGIN identifies the exact Vercel production origin that can submit browser mutations. A newly assigned domain requires updating that value and publishing Sites. The admin storage summary estimates project database row bytes and sums the recorded sizes of that project’s attachments. Shared D1 page and index overhead cannot be attributed to an individual project. Forecasts use the proposed January 2027 Sites rates and the administrator's traffic and available-credit assumptions. Vercel usage is billed separately.
