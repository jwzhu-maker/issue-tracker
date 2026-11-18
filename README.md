# Issue tracker

A shared UAT workspace with reporter and administrator sign-in, issue history, testing statistics, image evidence, and on-demand video playback. The web app runs on a Cloudflare Worker through Sites. D1 stores accounts, tickets, sessions, and events. R2 stores attachment bytes.

## Start using the site

- Open `/login` to register as a reporter or sign in with a name or email and password. All registered users participate in the same workspace. They can read its tickets and attachments, report issues, and update statuses.
- Open `/admin` and choose **First-time administrator setup**. Use the private setup key supplied to the owner. Create your own administrator name, email, and password. Setup succeeds only while the database has no administrator.
- Under **User management**, add reporters, block or unblock accounts, or export workspace statistics as CSV. Blocking invalidates active browser sessions and API tokens.
- Signed-out visitors see fictional sample issues. Signing in switches to shared database records. The new live workspace starts empty.

## Reporting

A ticket includes a title, description, module, priority, reporter, creation date, and status history. Its statuses are New, Open, In progress, Fixed, and Closed. A tester can reopen a ticket after retesting. Search and filter under **All issues** or view **My reports**.

Attach up to 10 PNG, JPEG, WebP, MP4, or WebM files, with a combined maximum of 24 MB. The individual limits are 5 MB per image and 20 MB per video. The browser loads videos on demand. Attachments require an active account.

## AI and developer API

The **API access** screen documents the endpoints. Use a dedicated reporter account for a coding tool. POST JSON to `/api/login` with `identity`, `password`, and `api: true`. Send the returned token in the Authorization bearer header. Tokens expire after 24 hours and can be revoked with POST `/api/logout`.

GET `/api/issues` lists tickets. The optional `status` query filters them. GET `/api/issues/{id}` returns details, file references and history. POST `/api/issues` accepts JSON, or multipart form data with repeated `files` fields. PATCH `/api/issues/{id}` accepts a status and current integer version. Each transition to Fixed also requires a nonblank `comment` (up to 4,000 characters) explaining the fix or its cause. The comment is recorded in that status change’s history entry. On HTTP 409, read the ticket again before deciding whether to update it.

The tracker records work. A coding agent needs its own authorized source checkout and test runner to implement and verify software fixes. Give it this site's base URL and credentials through its secret store.

## Local development

Use Node.js 22.13 or later and install the locked dependencies with `npm run install:ci`. Set up the Sites portable execution profile if this is a fresh checkout. To configure administrator setup, put the SHA-256 hex digest of a private, randomly generated setup key into `ADMIN_SETUP_HASH` in the ignored `.dev.vars` file. For hosted environments, configure that value as a Site secret.

Build with `npm run build`. Apply each SQL file in `drizzle/` in order to a fresh local database using the following command, substituting the migration filename as needed.

```sh
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_mature_ultimo.sql
npm run start -- --port 8787
```

The local database is separate from production. Run `node scripts/verify-api.mjs` to exercise authentication, permissions, uploads, concurrency, and reporting against disposable D1 and R2 stores.

The Sites publishing workflow builds and deploys the Worker, applies database migrations, and binds D1 and R2. Moving this version to Vercel or AWS requires adapting the database and object-storage calls to the chosen services.


## Shared Vercel frontend

Pushes to `jwzhu-maker/issue-tracker` on `main` trigger Vercel to check frontend syntax, test the estimate calculation and exercise the API with disposable D1 and R2 storage before publishing the frontend. Requests under `/api` go to the existing Sites API. Both domains use the same tickets, database and attachments. Each domain has its own login cookie.

### Hourly backend release

The Sites task checks the current GitHub `main` commit and the corresponding Vercel production deployment. Use the full commit SHA throughout. If that SHA is already live on Sites, finish without building. If Vercel is still building or its tests failed, retain the last successful backend and check again on the next run.

For a new ready commit, check out that exact revision from the connected private GitHub repository in a clean directory. Open the linked Sites project using its source workflow and a fresh scoped source credential. Fast-forward its checkout to the verified GitHub commit. If the histories diverge, report the conflict. Preserve the existing project ID, audience, D1 and R2 bindings and hosted environment. Run the locked install, API and estimate tests, and the Sites production build. Recheck the GitHub head before publication. Save and publish the matching archive using the native Sites tools, wait for a successful deployment, then smoke-test the anonymous session endpoint on the Sites and Vercel URLs. If a matching version or deployment already exists, resume it. Keep credentials out of the repository and run reports.

The Sites environment variable TRUSTED_FRONTEND_ORIGIN identifies the exact Vercel production origin that can submit browser mutations. A newly assigned domain requires updating that value and publishing Sites. The admin storage summary uses D1's measured database size and recorded attachment sizes. Forecasts use the proposed January 2027 Sites rates and the administrator's traffic and available-credit assumptions. Vercel usage is billed separately.
