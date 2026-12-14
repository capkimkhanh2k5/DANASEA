export interface ScrollAnchorElement {
  getBoundingClientRect: () => { top: number };
}

export interface ScrollAnchorDocument {
  getElementById: (id: string) => ScrollAnchorElement | null;
  body?: unknown;
}

export interface ScrollAnchorWindow {
  scrollY: number;
  scrollTo: (options: { top: number; left?: number; behavior?: ScrollBehavior }) => void;
}

export interface ScrollAnchorObserver {
  observe: (target: unknown, options: { childList: boolean; subtree: boolean }) => void;
  disconnect: () => void;
}

export interface ScrollAnchorOptions {
  headerHeight?: number;
  maxWaitMs?: number;
  pollIntervalMs?: number;
  doc?: ScrollAnchorDocument | null;
  win?: ScrollAnchorWindow | null;
  createObserver?: (onMutation: () => void) => ScrollAnchorObserver | null;
}

const VALID_HASH_PATTERN = /^#[a-zA-Z0-9_-]+$/;

export function isValidHashAnchor(hash: string): boolean {
  return VALID_HASH_PATTERN.test(hash);
}

/**
 * Scrolls to a hash anchor once its element mounts, observing DOM mutations for lazy-loaded pages.
 */
export function scrollToHashAnchor(hash: string, options: ScrollAnchorOptions = {}): () => void {
  if (!isValidHashAnchor(hash)) {
    return () => {};
  }

  const doc: ScrollAnchorDocument | null =
    options.doc !== undefined ? options.doc : typeof document !== "undefined" ? document : null;
  const win: ScrollAnchorWindow | null =
    options.win !== undefined ? options.win : typeof window !== "undefined" ? window : null;

  if (!doc || !win) {
    return () => {};
  }

  const headerHeight = options.headerHeight ?? 80;
  const maxWaitMs = options.maxWaitMs ?? 2500;
  const pollIntervalMs = options.pollIntervalMs ?? 80;
  const targetId = hash.slice(1);

  let disposed = false;
  let observer: ScrollAnchorObserver | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let stopTimer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (stopTimer !== null) {
      clearTimeout(stopTimer);
      stopTimer = null;
    }
  };

  const tryScroll = (): boolean => {
    if (disposed) return true;
    const element = doc.getElementById(targetId);
    if (!element) return false;
    const top = Math.max(0, element.getBoundingClientRect().top + win.scrollY - headerHeight);
    win.scrollTo({ top, behavior: "smooth" });
    cleanup();
    return true;
  };

  if (tryScroll()) {
    return cleanup;
  }

  const defaultCreateObserver = (cb: () => void): ScrollAnchorObserver | null => {
    if (typeof MutationObserver === "undefined") return null;
    const nativeObserver = new MutationObserver(cb);
    return {
      observe: (target, observeOptions) => nativeObserver.observe(target as Node, observeOptions),
      disconnect: () => nativeObserver.disconnect(),
    };
  };

  const createObserver = options.createObserver ?? defaultCreateObserver;
  if (doc.body) {
    observer = createObserver(() => {
      tryScroll();
    });
    if (observer) {
      observer.observe(doc.body, { childList: true, subtree: true });
    }
  }

  pollTimer = setInterval(() => {
    tryScroll();
  }, pollIntervalMs);

  stopTimer = setTimeout(() => {
    cleanup();
  }, maxWaitMs);

  return cleanup;
}
