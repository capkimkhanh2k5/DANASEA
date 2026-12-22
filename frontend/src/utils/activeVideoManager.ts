/**
 * Coordinates interactive preview video playback so at most one preview card
 * decodes/plays simultaneously and active players pause when the tab is hidden.
 */

export interface ManagedVideoController {
  pause: () => void;
}

export interface ActiveVideoManager {
  register: (id: string, controller: ManagedVideoController) => void;
  unregister: (id: string) => void;
  requestPlay: (id: string) => void;
  notifyPaused: (id: string) => void;
  pauseAll: () => void;
  getActiveId: () => string | null;
}

export function createActiveVideoManager(): ActiveVideoManager {
  const controllers = new Map<string, ManagedVideoController>();
  let activeId: string | null = null;

  return {
    register(id, controller) {
      controllers.set(id, controller);
    },

    unregister(id) {
      controllers.delete(id);
      if (activeId === id) {
        activeId = null;
      }
    },

    requestPlay(id) {
      if (activeId && activeId !== id) {
        const current = controllers.get(activeId);
        current?.pause();
      }
      activeId = id;
    },

    notifyPaused(id) {
      if (activeId === id) {
        activeId = null;
      }
    },

    pauseAll() {
      for (const controller of controllers.values()) {
        controller.pause();
      }
      activeId = null;
    },

    getActiveId() {
      return activeId;
    },
  };
}

export const activeVideoManager = createActiveVideoManager();

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      activeVideoManager.pauseAll();
    }
  });
}
