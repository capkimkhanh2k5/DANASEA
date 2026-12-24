package com.danasea.backend.modules.communication.infrastructure.email;

import java.time.Duration;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.stereotype.Component;

import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;

@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "app.scheduler.enabled", havingValue = "false")
@ConditionalOnProperty(name = "app.transactional-email.worker.standalone", havingValue = "true")
class StandaloneEmailWorker {
    private final TransactionalEmailWorker worker;
    private final TransactionalEmailProperties properties;
    private final ThreadPoolTaskScheduler timer = new ThreadPoolTaskScheduler();

    @EventListener(ApplicationReadyEvent.class)
    void start() {
        if (!properties.shouldRunWorker()) return;
        timer.setThreadNamePrefix("transactional-email-");
        timer.initialize();
        timer.scheduleWithFixedDelay(worker::runWorkerCycle,
                Duration.ofMillis(properties.getWorker().getPollIntervalMs()));
    }

    @PreDestroy
    void stop() {
        timer.shutdown();
    }
}
