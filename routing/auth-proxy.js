import { isIP } from 'node:net';
import { ipAddress, next } from '@vercel/functions';

export const config = {runtime:'nodejs'};

// Vercel sets the address at ingress. Only the fixed Sites API rewrite receives these headers.
export default function authProxy(request) {
  const headers = new Headers(request.headers);
  headers.delete('x-proxy-secret');
  headers.delete('x-client-ip');
  const address = ipAddress(request);
  const secret = process.env.TRUSTED_PROXY_SECRET;
  if (secret && address && isIP(address)) {
    headers.set('x-client-ip', address);
    headers.set('x-proxy-secret', secret);
  }
  return next({ request: { headers } });
}
