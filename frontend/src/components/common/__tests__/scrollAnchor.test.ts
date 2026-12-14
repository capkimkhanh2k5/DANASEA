import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidHashAnchor,
  scrollToHashAnchor,
  type ScrollAnchorDocument,
  type ScrollAnchorObserver,
  type ScrollAnchorWindow,
} from '../scrollAnchor.ts';

describe('scrollAnchor — cold-load lazy anchor scrolling', () => {
  it('validates safe anchor identifiers only', () => {
    assert.equal(isValidHashAnchor('#select-and-hold'), true);
    assert.equal(isValidHashAnchor('#payment_qr_1'), true);
    assert.equal(isValidHashAnchor('#'), false);
    assert.equal(isValidHashAnchor(''), false);
    assert.equal(isValidHashAnchor('#foo bar'), false);
    assert.equal(isValidHashAnchor('#foo[href]'), false);
  });

  it('scrolls immediately when anchor element is already mounted', () => {
    const calls: Array<{ top: number; behavior?: ScrollBehavior }> = [];
    const doc: ScrollAnchorDocument = {
      getElementById: (id) =>
        id === 'assessment-colours' ? { getBoundingClientRect: () => ({ top: 420 }) } : null,
      body: {},
    };
    const win: ScrollAnchorWindow = {
      scrollY: 100,
      scrollTo: (opts) => calls.push(opts),
    };

    const cleanup = scrollToHashAnchor('#assessment-colours', { doc, win });
    cleanup();

    assert.equal(calls.length, 1);
    assert.equal(calls[0].top, 440);
    assert.equal(calls[0].behavior, 'smooth');
  });

  it('waits via MutationObserver when lazy LegalPolicyPage mounts asynchronously (VI/EN cold load)', () => {
    const calls: Array<{ top: number; behavior?: ScrollBehavior }> = [];
    let mounted = false;
    let triggerMutation: (() => void) | undefined;
    let disconnected = false;

    const doc: ScrollAnchorDocument = {
      getElementById: (id) =>
        mounted && id === 'payment-and-qr'
          ? { getBoundingClientRect: () => ({ top: 680 }) }
          : null,
      body: {},
    };
    const win: ScrollAnchorWindow = {
      scrollY: 0,
      scrollTo: (opts) => calls.push(opts),
    };
    const observer: ScrollAnchorObserver = {
      observe: () => {},
      disconnect: () => {
        disconnected = true;
      },
    };

    const cleanup = scrollToHashAnchor('#payment-and-qr', {
      doc,
      win,
      maxWaitMs: 500,
      pollIntervalMs: 50,
      createObserver: (cb) => {
        triggerMutation = cb;
        return observer;
      },
    });

    assert.equal(calls.length, 0);
    assert.equal(disconnected, false);

    // Simulate lazy route chunk resolving and rendering the section anchor
    mounted = true;
    triggerMutation?.();

    assert.equal(calls.length, 1);
    assert.equal(calls[0].top, 600);
    assert.equal(disconnected, true);
    cleanup();
  });

  it('cancels observer and avoids scrolling after cleanup', async () => {
    const calls: Array<{ top: number; behavior?: ScrollBehavior }> = [];
    let disconnected = false;

    const doc: ScrollAnchorDocument = {
      getElementById: () => null,
      body: {},
    };
    const win: ScrollAnchorWindow = {
      scrollY: 0,
      scrollTo: (opts) => calls.push(opts),
    };

    const cleanup = scrollToHashAnchor('#missing-anchor', {
      doc,
      win,
      maxWaitMs: 120,
      pollIntervalMs: 20,
      createObserver: () => ({
        observe: () => {},
        disconnect: () => {
          disconnected = true;
        },
      }),
    });

    cleanup();
    await new Promise((resolve) => setTimeout(resolve, 40));

    assert.equal(disconnected, true);
    assert.equal(calls.length, 0);
  });
});
