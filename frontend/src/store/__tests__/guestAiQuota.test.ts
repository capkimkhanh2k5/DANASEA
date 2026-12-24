import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GUEST_FREE_CHAT_LIMIT,
  GUEST_CHAT_COUNT_STORAGE_KEY,
  GUEST_CHAT_THREAD_STORAGE_KEY,
  clampGuestChatCount,
  getGuestChatCount,
  setGuestChatCount,
  incrementGuestChatCount,
  getRemainingGuestTurns,
  resetGuestChatCount,
  loadGuestAiThread,
  saveGuestAiThread,
  markGuestThreadReopenAfterLogin,
  clearGuestAiThread,
  mapHistoryMessagesToChatMessages,
  type StorageLike,
} from '../guestAiQuota.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('guestAiQuota — 5 free turns before sign-in', () => {
  it('starts with 5 free turns and decrements cleanly', () => {
    const storage = createMemoryStorage();
    assert.equal(GUEST_FREE_CHAT_LIMIT, 5);
    assert.equal(getGuestChatCount(storage), 0);
    assert.equal(getRemainingGuestTurns(storage), 5);

    incrementGuestChatCount(storage);
    assert.equal(getGuestChatCount(storage), 1);
    assert.equal(getRemainingGuestTurns(storage), 4);

    for (let i = 0; i < 4; i++) {
      incrementGuestChatCount(storage);
    }
    assert.equal(getGuestChatCount(storage), 5);
    assert.equal(getRemainingGuestTurns(storage), 0);
  });

  it('clamps overflow and invalid stored values', () => {
    const storage = createMemoryStorage();
    storage.setItem(GUEST_CHAT_COUNT_STORAGE_KEY, 'not-a-number');
    assert.equal(getGuestChatCount(storage), 0);
    assert.equal(clampGuestChatCount(-3), 0);
    assert.equal(clampGuestChatCount(99), GUEST_FREE_CHAT_LIMIT);

    setGuestChatCount(99, storage);
    assert.equal(getRemainingGuestTurns(storage), 0);

    resetGuestChatCount(storage);
    assert.equal(getRemainingGuestTurns(storage), 5);
  });

  it('persists guest conversation snapshot, marks reopenAfterLogin, and clears cleanly', () => {
    const storage = createMemoryStorage();
    assert.equal(loadGuestAiThread(storage), null);

    saveGuestAiThread({
      conversationId: 'conv-123',
      messages: [
        { id: 'u1', role: 'user', content: 'Chính sách hoàn hủy?', timestamp: 1000 },
        { id: 'a1', role: 'ai', content: 'Hoàn 100% trước 24h.', timestamp: 1001 },
      ],
    }, storage);

    const loaded = loadGuestAiThread(storage);
    assert.equal(loaded?.conversationId, 'conv-123');
    assert.equal(loaded?.messages.length, 2);
    assert.equal(loaded?.reopenAfterLogin, false);

    markGuestThreadReopenAfterLogin(storage);
    assert.equal(loadGuestAiThread(storage)?.reopenAfterLogin, true);

    storage.setItem(GUEST_CHAT_THREAD_STORAGE_KEY, '{broken');
    assert.equal(loadGuestAiThread(storage), null);

    clearGuestAiThread(storage);
    assert.equal(loadGuestAiThread(storage), null);
  });

  it('maps backend DESC message history to chronological UI messages with cards', () => {
    const mapped = mapHistoryMessagesToChatMessages([
      {
        id: 'm3',
        role: 'ASSISTANT',
        content: 'DANASEA hỗ trợ VNPAY.',
        createdAt: '2026-11-27T03:00:02Z',
        responsePayload: JSON.stringify({
          responseStatus: 'ANSWERED',
          cards: [{ id: 'c1', type: 'PAYMENT_PROVIDERS', status: 'AVAILABLE', facts: {} }],
        }),
      },
      {
        id: 'm2',
        role: 'TOOL',
        content: '{"ignored":true}',
        createdAt: '2026-11-27T03:00:01Z',
      },
      {
        id: 'm1',
        role: 'USER',
        content: 'Hỗ trợ thanh toán nào?',
        createdAt: '2026-11-27T03:00:00Z',
      },
    ]);

    assert.equal(mapped.length, 2);
    assert.equal(mapped[0].role, 'user');
    assert.equal(mapped[0].content, 'Hỗ trợ thanh toán nào?');
    assert.equal(mapped[1].role, 'ai');
    assert.equal(mapped[1].responseStatus, 'ANSWERED');
    assert.equal(mapped[1].cards?.[0]?.type, 'PAYMENT_PROVIDERS');
  });

  it('preserves confirmationOutcome on BOOKING_CONFIRMATION cards from history payload', () => {
    const mapped = mapHistoryMessagesToChatMessages([
      {
        id: 'm2',
        role: 'ASSISTANT',
        content: 'Thẻ giữ chỗ',
        createdAt: '2026-12-06T06:00:00Z',
        responsePayload: JSON.stringify({
          responseStatus: 'ANSWERED',
          cards: [
            {
              id: 'tool-1',
              type: 'BOOKING_CONFIRMATION',
              status: 'CONFIRMATION_PENDING',
              facts: { cardId: 'card-1' },
              confirmationOutcome: {
                status: 'success',
                bookingId: '7a2f1c4d-1234-4abc-9def-0123456789ab',
                bookingStatus: 'HOLD',
                holdExpiresAt: '2026-12-06T06:05:00Z',
                totalAmount: 280000,
              },
            },
          ],
        }),
      },
    ]);

    assert.equal(mapped.length, 1);
    const card = mapped[0].cards?.[0];
    assert.equal(card?.type, 'BOOKING_CONFIRMATION');
    assert.equal(card?.confirmationOutcome?.status, 'success');
    assert.equal(card?.confirmationOutcome?.bookingStatus, 'HOLD');
    assert.equal(card?.confirmationOutcome?.bookingId, '7a2f1c4d-1234-4abc-9def-0123456789ab');
  });

  it('filters out intermediate tool-call ASSISTANT rows, blank ASSISTANT rows, and TOOL rows while keeping card-only ASSISTANT rows', () => {
    const mapped = mapHistoryMessagesToChatMessages([
      {
        id: 'm-final',
        role: 'ASSISTANT',
        content: 'Tôi tìm thấy các dịch vụ phù hợp.',
        createdAt: '2026-12-22T10:20:06Z',
        responsePayload: JSON.stringify({
          responseStatus: 'ANSWERED',
          cards: [{ id: 'c1', type: 'SERVICE_LIST', status: 'AVAILABLE', facts: {} }],
        }),
      },
      {
        id: 'm-card-only',
        role: 'ASSISTANT',
        content: '',
        createdAt: '2026-12-22T10:20:05Z',
        responsePayload: JSON.stringify({
          responseStatus: 'ANSWERED',
          cards: [{ id: 'c0', type: 'SERVICE_LIST', status: 'AVAILABLE', facts: {} }],
        }),
      },
      {
        id: 'm-blank',
        role: 'ASSISTANT',
        content: '   ',
        createdAt: '2026-12-22T10:20:04Z',
      },
      {
        id: 'm-tool',
        role: 'TOOL',
        content: '{"status":"AVAILABLE"}',
        createdAt: '2026-12-22T10:20:03Z',
      },
      {
        id: 'm-call-2',
        role: 'ASSISTANT',
        content: null,
        toolCalls: '[{"id":"call_2","name":"ai_smart_search"}]',
        createdAt: '2026-12-22T10:20:02Z',
      },
      {
        id: 'm-call-1',
        role: 'ASSISTANT',
        content: null,
        toolCalls: '[{"id":"call_1","name":"ai_smart_search"}]',
        createdAt: '2026-12-22T10:20:01Z',
      },
      {
        id: 'm-user',
        role: 'USER',
        content: 'Đề xuất cho tôi hoạt động ngày 2/1/2027',
        createdAt: '2026-12-22T10:20:00Z',
      },
    ]);

    assert.equal(mapped.length, 3);
    assert.deepEqual(
      mapped.map((m) => m.id),
      ['m-user', 'm-card-only', 'm-final']
    );
  });

  it('keeps ASSISTANT messages when toolCalls is empty array string or array, and filters empty-card payloads with blank content', () => {
    const mapped = mapHistoryMessagesToChatMessages([
      {
        id: 'm-ok-arr-str',
        role: 'ASSISTANT',
        content: 'Chào bạn!',
        toolCalls: '[]',
        createdAt: '2026-12-22T10:21:02Z',
      },
      {
        id: 'm-ok-arr-raw',
        role: 'ASSISTANT',
        content: 'Tôi có thể giúp gì?',
        toolCalls: [],
        createdAt: '2026-12-22T10:21:01Z',
      },
      {
        id: 'm-empty-cards',
        role: 'ASSISTANT',
        content: '   ',
        responsePayload: JSON.stringify({ responseStatus: 'ANSWERED', cards: [] }),
        createdAt: '2026-12-22T10:21:00Z',
      },
    ]);

    assert.deepEqual(
      mapped.map((m) => m.id),
      ['m-ok-arr-raw', 'm-ok-arr-str']
    );
  });
});
