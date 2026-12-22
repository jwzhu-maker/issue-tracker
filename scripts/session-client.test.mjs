import test from 'node:test';
import assert from 'node:assert/strict';
import {sessionClient} from '../server/session-client.mjs';

test('session labels distinguish mobile and desktop clients and omit unrecognized input',()=>{
  assert.deepEqual(sessionClient('Mozilla (iPhone; CPU iPhone OS 18 like Mac OS X) Version/18.0 Mobile Safari/604'),['Safari 18','iOS']);
  assert.deepEqual(sessionClient('Mozilla (Linux; Android 17) Chrome/158 Mobile Safari/537'),['Chrome 158','Android']);
  assert.deepEqual(sessionClient('Mozilla (Macintosh; Intel Mac OS X) Chrome/120 Safari/537 Edg/120'),['Edge 120','macOS']);
  assert.deepEqual(sessionClient('curl/8.3.0'),['curl 8',null]);
  assert.deepEqual(sessionClient('Private Client 123'),[null,null]);
});
