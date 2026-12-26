import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSseBuffer } from '../realtimeService';

test('parseSseBuffer extracts events, ignores heartbeat comments, and preserves remainder', () => {
  const chunk1 =
    ': heartbeat\n\n' +
    'event: connected\n' +
    'data: {"status":"ok"}\n\n' +
    'event: chat.message\n' +
    'data: {"id":"m1","content":"Xin chao"';

  const first = parseSseBuffer(chunk1);
  assert.equal(first.events.length, 1);
  assert.equal(first.events[0].event, 'connected');
  assert.equal(first.events[0].data, '{"status":"ok"}');
  assert.equal(first.remainder, 'event: chat.message\ndata: {"id":"m1","content":"Xin chao"');

  const second = parseSseBuffer(`${first.remainder}}\n\n`);
  assert.equal(second.events.length, 1);
  assert.equal(second.events[0].event, 'chat.message');
  assert.equal(second.events[0].data, '{"id":"m1","content":"Xin chao"}');
  assert.equal(second.remainder, '');
});

test('parseSseBuffer supports CRLF and multi-line data blocks', () => {
  const raw = 'event: notification.created\r\ndata: {"id":\r\ndata: "n1"}\r\n\r\n';
  const result = parseSseBuffer(raw);
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].event, 'notification.created');
  assert.equal(result.events[0].data, '{"id":\n"n1"}');
});
