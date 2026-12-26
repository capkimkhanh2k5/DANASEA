import { useAuthStore } from '../store/useAuthStore';
import { refreshAccessToken, TOKEN_REFRESH_SKEW_MS } from './apiClient';
import { getTokenExpiryMs } from './sessionEvents';

export type RealtimeEventName =
  | 'connected'
  | 'chat.message'
  | 'notification.created'
  | 'notification.read';

export interface ParsedSseEvent {
  event: string;
  data: string;
}

export type RealtimeListener<T = unknown> = (payload: T) => void;
export type RealtimeStatusListener = (connected: boolean) => void;

/**
 * Pure SSE block parser supporting multi-line `data:` fields and ignoring heartbeat comments.
 */
export function parseSseBuffer(buffer: string): {
  events: ParsedSseEvent[];
  remainder: string;
} {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const remainder = blocks.pop() ?? '';
  const events: ParsedSseEvent[] = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const rawLine of block.split('\n')) {
      if (!rawLine || rawLine.startsWith(':')) continue;
      if (rawLine.startsWith('event:')) {
        eventName = rawLine.slice('event:'.length).trim() || 'message';
      } else if (rawLine.startsWith('data:')) {
        dataLines.push(rawLine.slice('data:'.length).trimStart());
      }
    }

    if (dataLines.length > 0) {
      events.push({ event: eventName, data: dataLines.join('\n') });
    }
  }

  return { events, remainder };
}

class RealtimeService {
  private running = false;
  private connected = false;
  private abortController: AbortController | null = null;
  private reconnectTimer: number | null = null;
  private backoffMs = 1500;
  private readonly listeners = new Map<string, Set<RealtimeListener<unknown>>>();
  private readonly statusListeners = new Set<RealtimeStatusListener>();
  private lifecycleAttached = false;

  isConnected(): boolean {
    return this.connected;
  }

  subscribe<T = unknown>(eventName: RealtimeEventName, listener: RealtimeListener<T>): () => void {
    let set = this.listeners.get(eventName);
    if (!set) {
      set = new Set();
      this.listeners.set(eventName, set);
    }
    const wrapped = listener as RealtimeListener<unknown>;
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  }

  subscribeStatus(listener: RealtimeStatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.connected);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  start(): void {
    if (typeof window === 'undefined') return;
    if (this.running) return;
    this.running = true;
    this.backoffMs = 1500;
    this.attachLifecycle();
    void this.connect();
  }

  stop(): void {
    this.running = false;
    this.clearReconnectTimer();
    this.abortController?.abort();
    this.abortController = null;
    this.setConnected(false);
    this.detachLifecycle();
  }

  private setConnected(next: boolean): void {
    if (this.connected === next) return;
    this.connected = next;
    for (const listener of this.statusListeners) {
      try {
        listener(next);
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  private emit(eventName: string, rawData: string): void {
    let parsed: unknown = rawData;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      // Non-JSON payload fallback
    }
    const set = this.listeners.get(eventName);
    if (!set) return;
    for (const listener of set) {
      try {
        listener(parsed);
      } catch {
        // Isolate listener failures
      }
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (!this.running || typeof window === 'undefined') return;
    this.clearReconnectTimer();
    const jitter = Math.floor(Math.random() * 500);
    const delay = Math.min(30_000, this.backoffMs) + jitter;
    this.backoffMs = Math.min(30_000, this.backoffMs * 2);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.running) {
        void this.connect();
      }
    }, delay);
  }

  private async resolveFreshToken(forceRefresh = false): Promise<string | null> {
    const { isAuthenticated, accessToken } = useAuthStore.getState();
    if (!isAuthenticated || !accessToken) return null;

    const exp = getTokenExpiryMs(accessToken);
    const needsRefresh = forceRefresh || (exp !== null && exp - Date.now() <= TOKEN_REFRESH_SKEW_MS);
    if (!needsRefresh) return accessToken;

    try {
      return await refreshAccessToken();
    } catch {
      return null;
    }
  }

  private async connect(retryAfter401 = true): Promise<void> {
    if (!this.running) return;
    this.clearReconnectTimer();
    this.abortController?.abort();

    const token = await this.resolveFreshToken(false);
    if (!token || !this.running) {
      this.setConnected(false);
      return;
    }

    const controller = new AbortController();
    this.abortController = controller;

    try {
      const response = await fetch('/api/realtime/stream', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'text/event-stream',
          'Cache-Control': 'no-cache',
        },
        credentials: 'include',
        signal: controller.signal,
      });

      if (response.status === 401 && retryAfter401) {
        const refreshed = await this.resolveFreshToken(true);
        if (refreshed && this.running && !controller.signal.aborted) {
          void this.connect(false);
          return;
        }
        this.setConnected(false);
        return;
      }

      if (!response.ok || !response.body) {
        this.setConnected(false);
        this.scheduleReconnect();
        return;
      }

      this.backoffMs = 1500;
      this.setConnected(true);

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (this.running && !controller.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const { events, remainder } = parseSseBuffer(buffer);
        buffer = remainder;
        for (const ev of events) {
          this.emit(ev.event, ev.data);
        }
      }

      this.setConnected(false);
      if (this.running && !controller.signal.aborted) {
        this.scheduleReconnect();
      }
    } catch {
      this.setConnected(false);
      if (this.running && !controller.signal.aborted) {
        this.scheduleReconnect();
      }
    }
  }

  private readonly handleWake = () => {
    if (!this.running || this.connected) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    this.backoffMs = 1500;
    void this.connect();
  };

  private attachLifecycle(): void {
    if (this.lifecycleAttached || typeof window === 'undefined') return;
    this.lifecycleAttached = true;
    window.addEventListener('online', this.handleWake);
    document.addEventListener('visibilitychange', this.handleWake);
  }

  private detachLifecycle(): void {
    if (!this.lifecycleAttached || typeof window === 'undefined') return;
    this.lifecycleAttached = false;
    window.removeEventListener('online', this.handleWake);
    document.removeEventListener('visibilitychange', this.handleWake);
  }
}

export const realtimeService = new RealtimeService();
