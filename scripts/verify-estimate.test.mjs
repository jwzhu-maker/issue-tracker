import assert from 'node:assert/strict';
import test from 'node:test';
import { storageEstimate } from '../public/storage.js';

test('converts bytes to GiB, adds traffic and applies the available allowance', () => {
  const usage = {databaseBytes: 2 ** 30, imageBytes: 2 ** 29, videoBytes: 2 ** 29};
  assert.deepEqual(storageEstimate(usage, 100000, 125, 0.04),
    {storage: 178.75, total: 194.75, overage: 69.75, dollars: 69.75 * 0.04});
  assert.equal(storageEstimate(usage, 0, 200, 0.04).dollars, 0);
  assert.equal(storageEstimate({...usage, databaseBytes: null}, 0, 0, 0), null);
});

