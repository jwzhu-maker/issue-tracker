import { isIP } from 'node:net';
import { ipAddress, next } from '@vercel/functions';
import { logAccess } from '../server/access-log.mjs';

export const config = {runtime:'nodejs'};

// Vercel serves the frontend itself. Only the fixed Sites API rewrite receives proxy credentials.
export default function authProxy(request) {
  const address = ipAddress(request);
  const ip = address && isIP(address) ? address : null;
  const requestId = crypto.randomUUID();
  logAccess(request, 'vercel', {ip, source:ip ? 'vercel' : 'unknown'}, requestId, Date.now());
  if (!new URL(request.url).pathname.startsWith('/api/')) return next();

  const headers = new Headers(request.headers);
  headers.delete('x-proxy-secret');
  headers.delete('x-client-ip');
  headers.delete('x-tracker-request-id');
  const secret = process.env.TRUSTED_PROXY_SECRET;
  if (secret && ip) {
    headers.set('x-client-ip', ip);
    headers.set('x-proxy-secret', secret);
    headers.set('x-tracker-request-id', requestId);
  }
  return next({ request: { headers } });
}
