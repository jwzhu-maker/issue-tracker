import assert from 'node:assert/strict';
import test from 'node:test';
import authProxy from '../routing/auth-proxy.js';

test('Vercel replaces the proxy identity only with the platform IP and configured secret', t => {
  const previous = process.env.TRUSTED_PROXY_SECRET;
  t.after(() => {
    if (previous === undefined) delete process.env.TRUSTED_PROXY_SECRET;
    else process.env.TRUSTED_PROXY_SECRET = previous;
  });
  function forwarded(address) {
    const headers = {'x-client-ip':'192.0.2.1', 'x-proxy-secret':'external', cookie:'example=one'};
    if (address) headers['x-real-ip'] = address;
    return authProxy(new Request('https://example.test/api/login', {headers})).headers;
  }
  process.env.TRUSTED_PROXY_SECRET = 'test-environment-only';
  const result = forwarded('2001:db8::1');
  assert.equal(result.get('x-middleware-request-x-client-ip'), '2001:db8::1');
  assert.equal(result.get('x-middleware-request-x-proxy-secret'), process.env.TRUSTED_PROXY_SECRET);
  assert.equal(result.get('x-middleware-request-cookie'), 'example=one');
  assert.equal(result.get('x-proxy-secret'), null);
  for (const invalid of [undefined, 'not-an-ip']) {
    assert.equal(forwarded(invalid).get('x-middleware-request-x-proxy-secret'), null);
  }
  delete process.env.TRUSTED_PROXY_SECRET;
  assert.equal(forwarded('192.0.2.2').get('x-middleware-request-x-client-ip'), null);
});
