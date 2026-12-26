import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { useToastStore } from '../useToastStore';

describe('useToastStore', () => {
  beforeEach(() => {
    useToastStore.getState().clearAll();
  });

  afterEach(() => {
    useToastStore.getState().clearAll();
  });

  test('deduplicates identical active toasts instead of stacking duplicates', () => {
    const firstId = useToastStore.getState().showToast({
      type: 'success',
      message: 'Đã hủy giữ chỗ',
      duration: 0,
    });
    const secondId = useToastStore.getState().showToast({
      type: 'success',
      message: 'Đã hủy giữ chỗ',
      duration: 0,
    });

    assert.equal(secondId, firstId);
    assert.equal(useToastStore.getState().toasts.length, 1);
  });

  test('caps active toasts at 3 and marks oldest as leaving when adding a 4th', () => {
    const id1 = useToastStore.getState().showToast({ type: 'info', message: 'Toast 1', duration: 0 });
    useToastStore.getState().showToast({ type: 'info', message: 'Toast 2', duration: 0 });
    useToastStore.getState().showToast({ type: 'info', message: 'Toast 3', duration: 0 });
    useToastStore.getState().showToast({ type: 'info', message: 'Toast 4', duration: 0 });

    const toasts = useToastStore.getState().toasts;
    const active = toasts.filter((t) => !t.leaving);
    const oldest = toasts.find((t) => t.id === id1);

    assert.equal(active.length, 3);
    assert.equal(oldest?.leaving, true);
  });

  test('removeToast marks toast as leaving before removing it after exit delay', async () => {
    const id = useToastStore.getState().showToast({
      type: 'success',
      message: 'Saved',
      duration: 0,
    });

    useToastStore.getState().removeToast(id);
    const leavingState = useToastStore.getState().toasts.find((t) => t.id === id);
    assert.equal(leavingState?.leaving, true);

    await new Promise((resolve) => setTimeout(resolve, 260));
    assert.equal(useToastStore.getState().toasts.find((t) => t.id === id), undefined);
  });
});
