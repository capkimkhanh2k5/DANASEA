import test from 'node:test';
import assert from 'node:assert/strict';
import { createActiveVideoManager } from '../activeVideoManager.ts';

test('activeVideoManager pauses previous player when a different video starts', () => {
  const manager = createActiveVideoManager();
  let pausedA = 0;
  let pausedB = 0;

  manager.register('card-a', { pause: () => { pausedA += 1; } });
  manager.register('card-b', { pause: () => { pausedB += 1; } });

  manager.requestPlay('card-a');
  assert.equal(manager.getActiveId(), 'card-a');
  assert.equal(pausedA, 0);

  manager.requestPlay('card-b');
  assert.equal(manager.getActiveId(), 'card-b');
  assert.equal(pausedA, 1);
  assert.equal(pausedB, 0);

  manager.pauseAll();
  assert.equal(manager.getActiveId(), null);
  assert.equal(pausedB, 1);
});

test('activeVideoManager clears active state on notifyPaused and unregister', () => {
  const manager = createActiveVideoManager();
  manager.register('card-1', { pause: () => {} });
  manager.requestPlay('card-1');
  assert.equal(manager.getActiveId(), 'card-1');

  manager.notifyPaused('card-1');
  assert.equal(manager.getActiveId(), null);

  manager.requestPlay('card-1');
  manager.unregister('card-1');
  assert.equal(manager.getActiveId(), null);
});
