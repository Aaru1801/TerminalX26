import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { test } from 'node:test';
import { isLocal, refusal } from '../src/access.js';

const req = (remoteAddress: string, headers: Record<string, string> = {}) => ({ socket: { remoteAddress }, headers }) as unknown as IncomingMessage;
const KEY = 'test-key-123';

test('only an un-forwarded loopback request counts as local', () => {
  assert.equal(isLocal(req('127.0.0.1')), true);
  assert.equal(isLocal(req('::1')), true);
  assert.equal(isLocal(req('127.0.0.1', { 'cf-connecting-ip': '203.0.113.9' })), false); // came through cloudflared
  assert.equal(isLocal(req('127.0.0.1', { 'x-forwarded-for': '203.0.113.9' })), false);
  assert.equal(isLocal(req('192.168.1.20')), false);
});

test('remote callers need the right key', () => {
  const cf = req('127.0.0.1', { 'cf-ray': 'abc' });
  assert.equal(refusal(req('127.0.0.1'), undefined, KEY), null);
  assert.equal(refusal(cf, KEY, KEY), null);
  assert.match(refusal(cf, undefined, KEY)!, /needs its Conduit key/);
  assert.match(refusal(cf, 'nope', KEY)!, /Wrong/);
  assert.match(refusal(cf, KEY, undefined)!, /Set CONDUIT_API_KEY/); // no key set: remote access is off
});
