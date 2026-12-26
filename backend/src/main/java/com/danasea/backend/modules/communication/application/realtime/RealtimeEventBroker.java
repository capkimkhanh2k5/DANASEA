package com.danasea.backend.modules.communication.application.realtime;

import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Slf4j
@Service
public class RealtimeEventBroker {

    static final long STREAM_TIMEOUT_MS = 30 * 60 * 1000L;
    static final int MAX_EMITTERS_PER_USER = 5;

    private final ConcurrentHashMap<UUID, CopyOnWriteArrayList<SseEmitter>> emittersByUser = new ConcurrentHashMap<>();

    public SseEmitter subscribe(UUID userId) {
        if (userId == null) {
            throw new IllegalArgumentException("userId must not be null");
        }
        SseEmitter emitter = new SseEmitter(STREAM_TIMEOUT_MS);
        CopyOnWriteArrayList<SseEmitter> list = emittersByUser.computeIfAbsent(
                userId,
                ignored -> new CopyOnWriteArrayList<>()
        );
        list.add(emitter);

        while (list.size() > MAX_EMITTERS_PER_USER) {
            SseEmitter oldest = list.remove(0);
            if (oldest != null) {
                try {
                    oldest.complete();
                } catch (Exception ignored) {
                    // Best-effort close for superseded tab connection
                }
            }
        }

        emitter.onCompletion(() -> removeEmitter(userId, emitter));
        emitter.onTimeout(() -> {
            removeEmitter(userId, emitter);
            try {
                emitter.complete();
            } catch (Exception ignored) {
                // Already completed
            }
        });
        emitter.onError(ex -> removeEmitter(userId, emitter));

        try {
            emitter.send(SseEmitter.event()
                    .name("connected")
                    .data(Map.of("status", "ok")));
        } catch (IOException | IllegalStateException ex) {
            removeEmitter(userId, emitter);
            try {
                emitter.completeWithError(ex);
            } catch (Exception ignored) {
                // Ignore
            }
        }

        return emitter;
    }

    public void sendToUser(UUID userId, String eventName, Object payload) {
        if (userId == null || eventName == null || eventName.isBlank()) {
            return;
        }
        CopyOnWriteArrayList<SseEmitter> list = emittersByUser.get(userId);
        if (list == null || list.isEmpty()) {
            return;
        }
        List<SseEmitter> broken = new ArrayList<>();
        for (SseEmitter emitter : list) {
            try {
                emitter.send(SseEmitter.event().name(eventName).data(payload));
            } catch (IOException | IllegalStateException ex) {
                broken.add(emitter);
            }
        }
        if (!broken.isEmpty()) {
            broken.forEach(emitter -> removeEmitter(userId, emitter));
        }
    }

    @Scheduled(fixedRate = 25_000)
    public void sendHeartbeats() {
        if (emittersByUser.isEmpty()) {
            return;
        }
        for (Map.Entry<UUID, CopyOnWriteArrayList<SseEmitter>> entry : emittersByUser.entrySet()) {
            UUID userId = entry.getKey();
            CopyOnWriteArrayList<SseEmitter> list = entry.getValue();
            if (list.isEmpty()) {
                emittersByUser.remove(userId, list);
                continue;
            }
            for (SseEmitter emitter : list) {
                try {
                    emitter.send(SseEmitter.event().comment("heartbeat"));
                } catch (IOException | IllegalStateException ex) {
                    removeEmitter(userId, emitter);
                }
            }
        }
    }

    @PreDestroy
    public void shutdown() {
        for (CopyOnWriteArrayList<SseEmitter> list : emittersByUser.values()) {
            for (SseEmitter emitter : list) {
                try {
                    emitter.complete();
                } catch (Exception ignored) {
                    // Best-effort completion on shutdown
                }
            }
            list.clear();
        }
        emittersByUser.clear();
    }

    int activeConnectionsCount(UUID userId) {
        CopyOnWriteArrayList<SseEmitter> list = emittersByUser.get(userId);
        return list == null ? 0 : list.size();
    }

    private void removeEmitter(UUID userId, SseEmitter emitter) {
        CopyOnWriteArrayList<SseEmitter> list = emittersByUser.get(userId);
        if (list == null) {
            return;
        }
        list.remove(emitter);
        if (list.isEmpty()) {
            emittersByUser.remove(userId, list);
        }
    }
}
