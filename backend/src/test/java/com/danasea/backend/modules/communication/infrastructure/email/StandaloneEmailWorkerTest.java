package com.danasea.backend.modules.communication.infrastructure.email;

import static org.mockito.Mockito.*;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

class StandaloneEmailWorkerTest {
    private final TransactionalEmailWorker worker = mock(TransactionalEmailWorker.class);
    private final TransactionalEmailProperties properties = new TransactionalEmailProperties();
    private final ApplicationContextRunner context = new ApplicationContextRunner()
            .withBean(TransactionalEmailWorker.class, () -> worker)
            .withBean(TransactionalEmailProperties.class, () -> properties)
            .withUserConfiguration(StandaloneEmailWorker.class);

    @Test
    void onlyRunsWhenExplicitlyEnabledAndGlobalSchedulerIsOff() {
        var standalone = context.withPropertyValues("app.transactional-email.worker.standalone=true");
        standalone.run(c -> org.assertj.core.api.Assertions.assertThat(c).doesNotHaveBean(StandaloneEmailWorker.class));
        context.withPropertyValues("app.scheduler.enabled=false")
                .run(c -> org.assertj.core.api.Assertions.assertThat(c).doesNotHaveBean(StandaloneEmailWorker.class));
        properties.setMode("live");
        properties.getWorker().setEnabled(true);
        standalone.withPropertyValues("app.scheduler.enabled=false").run(c -> {
            c.getBean(StandaloneEmailWorker.class).start();
            verify(worker, timeout(2000)).runWorkerCycle();
        });
    }
}
