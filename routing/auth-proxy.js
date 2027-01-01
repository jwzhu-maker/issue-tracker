import { isIP } from 'node:net';
import { ipAddress, next, waitUntil } from '@vercel/functions';
import { logAccess, pageRelayPath } from '../server/access-log.mjs';

export const config = {runtime:'nodejs'};

// Keep the relay outside /api so callers cannot have Vercel authenticate
// their own arbitrary page events. Never follow redirects with credentials.
const sitesOrigin = 'https://issue-tracker-uat-ys6aco.jwzhub.chatgpt.site';
async function relayPage(record, secret) {
  try {
    const response = await fetch(sitesOrigin + pageRelayPath, {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(5000),
      headers:{
        'x-client-ip':record.ip, 'x-proxy-secret':secret, 'x-tracker-request-id':record.requestId,
        'x-tracker-time':record.time, 'x-tracker-page':record.route, 'x-tracker-method':record.method,
        'x-tracker-browser':record.browser ?? '', 'x-tracker-os':record.os ?? '',
      },
    });
    if (response.status !== 204) console.error('Traffic page relay refused',response.status);
  } catch {
    console.error('Traffic page relay unavailable');
  }
}

// Only API requests receive proxy credentials on the rewritten request.
export default function authProxy(request) {
  const address = ipAddress(request);
  const ip = address && isIP(address) ? address : null;
  const requestId = crypto.randomUUID();
  const record = logAccess(request, 'vercel', {ip, source:ip ? 'vercel' : 'unknown'}, requestId, Date.now());
  const secret = process.env.TRUSTED_PROXY_SECRET;
  if (!new URL(request.url).pathname.startsWith('/api/')) {
    if (process.env.VERCEL_ENV === 'production' && secret && record?.ip && record.route !== 'unknown') {
      waitUntil(relayPage(record, secret));
    }
    return next();
  }

  const headers = new Headers(request.headers);
  headers.delete('x-proxy-secret');
  headers.delete('x-client-ip');
  headers.delete('x-tracker-request-id');
  if (secret && ip) {
    headers.set('x-client-ip', ip);
    headers.set('x-proxy-secret', secret);
    headers.set('x-tracker-request-id', requestId);
  }
  return next({ request: { headers } });
}
