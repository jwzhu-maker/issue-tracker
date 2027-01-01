import {sessionClient} from './session-client.mjs';

// Only fixed names can reach the log. Paths can contain session hashes, project
// codes and private resource IDs, even on requests that fail before routing.
const routes = new Set([
  'account','account/leave','account/logout-all','account/mfa','account/password','account/sessions','account/settings',
  'activity','admin','admin/recover','admin/setup','admin/traffic-logs','admin/site-storage','admin/storage','admin-handover',
  'assignees','browser/login','dashboard','feedback','files','home','home/project-links','issue-areas','issue-due',
  'issue-latest','issue-limit-requests','issue-search','issue-views','issue-worked','issues','issues/analyze',
  'knowledge','knowledge/import','knowledge/resolve-share','login','logout','logout-browser','password-reset',
  'project-health','project-reviews','project-reviews/daily','register','register/verify','reporter-fixes/seen',
  'reporter-verification','reporter-verification/set-password','sample/statistics','scm','scm/connections',
  'scm/hooks','scm/updates','scm/workflows','session','shared-knowledge','statistics','tokens','users','version',
  'work-areas','workspace-signup','workspace-signup/verify','workspaces','workspaces/restore',
]);
const requestIdPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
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
  let record;
  try {
    const [browser, os] = sessionClient(request.headers.get('user-agent'));
    record = {
      event:'http.access', layer, requestId, time:new Date(started).toISOString(),
      ip:client.ip, ipSource:client.source, browser, os,
      method:methods.has(request.method) ? request.method : 'OTHER',
      route:accessRoute(new URL(request.url).pathname),
      status, durationMs:layer === 'worker' ? Math.max(0, Date.now() - started) : undefined,
    };
    console.info(JSON.stringify(record));
  } catch {
    // A logging failure must never replace a response or trigger a retry.
  }
  return record;
}

export async function withWorkerLog(request, client, respond, archive) {
  const started = Date.now();
  const forwarded = client.source === 'proxy' && request.headers.get('x-tracker-request-id');
  const requestId = forwarded && requestIdPattern.test(forwarded)
    ? forwarded : crypto.randomUUID();
  let status = 500;
  try {
    const response = await respond();
    status = response.status;
    return response;
  } finally {
    const record = logAccess(request, 'worker', client, requestId, started, status);
    if (record) archive?.(record);
  }
}

// Vercel serves pages without calling the Worker. Only the authenticated
// server-to-server relay can supply a page event. Never accept arbitrary JSON.
export const pageRelayPath = '/_traffic/page';
const pages = new Set(['/','/login','/admin','/projects/:project/login','/projects/:project/admin']);
const browserLabel = /^(?:Edge|Opera|Samsung Internet|Firefox|Chrome|Safari|curl|okhttp|Postman|Python Requests|CFNetwork) \d{1,5}$/;
const systems = new Set(['Android','iOS','Windows','macOS','ChromeOS','Linux']);

export function pageArrival(request, client, now = Date.now()) {
  if (request.method !== 'POST' || client.source !== 'proxy') return null;
  const header = name => request.headers.get('x-tracker-'+name);
  const requestId = header('request-id'), route = header('page'), method = header('method');
  const browser = header('browser'), os = header('os'), started = Date.parse(header('time'));
  if (!pages.has(route) || !requestIdPattern.test(requestId) || !Number.isFinite(started) ||
      Math.abs(now-started)>60000) return null;
  return {
    event:'http.access',layer:'vercel',requestId,time:new Date(started).toISOString(),ip:client.ip,ipSource:'vercel',
    browser:browserLabel.test(browser)?browser:null,os:systems.has(os)?os:null,
    method:methods.has(method)?method:'OTHER',route,
  };
}
