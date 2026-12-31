import {sessionClient} from './session-client.mjs';

// Only fixed names can reach the log. Paths can contain session hashes, project
// codes and private resource IDs, even on requests that fail before routing.
const routes = new Set([
  'account','account/leave','account/logout-all','account/mfa','account/password','account/sessions','account/settings',
  'activity','admin','admin/recover','admin/setup','admin/site-storage','admin/storage','admin-handover',
  'assignees','browser/login','dashboard','feedback','files','home','home/project-links','issue-areas','issue-due',
  'issue-latest','issue-limit-requests','issue-search','issue-views','issue-worked','issues','issues/analyze',
  'knowledge','knowledge/import','knowledge/resolve-share','login','logout','logout-browser','password-reset',
  'project-health','project-reviews','project-reviews/daily','register','register/verify','reporter-fixes/seen',
  'reporter-verification','reporter-verification/set-password','sample/statistics','scm','scm/connections',
  'scm/hooks','scm/updates','scm/workflows','session','shared-knowledge','statistics','tokens','users','version',
  'work-areas','workspace-signup','workspace-signup/verify','workspaces','workspaces/restore',
]);
const methods = new Set(['GET','HEAD','POST','PATCH','PUT','DELETE','OPTIONS']);

export function accessRoute(pathname) {
  if (pathname === '/' || pathname === '/index.html') return '/';
  const page = /^\/(projects\/[^/]+\/)?(login|admin)\/?$/.exec(pathname);
  if (page) return (page[1] ? '/projects/:project/' : '/') + page[2];
  if (!pathname.startsWith('/api/')) return 'unknown';
  const path = pathname.replace(/^\/api\/(?:v2\/)?(?:as\/\d+\/)?/, '');
  const [first, second] = path.split('/', 2);
  const group = first + '/' + second;
  if (routes.has(group)) return '/api/' + group;
  return routes.has(first) ? '/api/' + first : '/api/unknown';
}

export function logAccess(request, layer, client, requestId, started, status) {
  try {
    const [browser, os] = sessionClient(request.headers.get('user-agent'));
    console.info(JSON.stringify({
      event:'http.access', layer, requestId, time:new Date(started).toISOString(),
      ip:client.ip, ipSource:client.source, browser, os,
      method:methods.has(request.method) ? request.method : 'OTHER',
      route:accessRoute(new URL(request.url).pathname),
      status, durationMs:layer === 'worker' ? Math.max(0, Date.now() - started) : undefined,
    }));
  } catch {
    // A logging failure must never replace a response or trigger a retry.
  }
}

export async function withWorkerLog(request, client, respond) {
  const started = Date.now();
  const forwarded = client.source === 'proxy' && request.headers.get('x-tracker-request-id');
  const requestId = forwarded && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(forwarded)
    ? forwarded : crypto.randomUUID();
  let status = 500;
  try {
    const response = await respond();
    status = response.status;
    return response;
  } finally {
    logAccess(request, 'worker', client, requestId, started, status);
  }
}
