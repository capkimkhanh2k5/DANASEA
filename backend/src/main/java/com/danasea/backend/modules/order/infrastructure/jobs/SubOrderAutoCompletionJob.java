package com.danasea.backend.modules.order.infrastructure.jobs;

import com.danasea.backend.modules.order.application.usecases.AutoCompleteSubOrdersUseCase;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;

@Component
@RequiredArgsConstructor
@Slf4j
public class SubOrderAutoCompletionJob {

    private final AutoCompleteSubOrdersUseCase autoCompleteSubOrdersUseCase;

    @Value("${app.scheduler.sub-order-completion-dry-run:false}")
    private boolean dryRun;

    public void setDryRun(boolean dryRun) {
        this.dryRun = dryRun;
    }

    @Scheduled(fixedDelayString = "${app.scheduler.sub-order-completion-delay:60s}")
    public void processAutoCompletion() {
        try {
            OffsetDateTime now = OffsetDateTime.now(AutoCompleteSubOrdersUseCase.VIETNAM_ZONE);
            if (dryRun) {
                var report = autoCompleteSubOrdersUseCase.inspectPendingBacklog(now);
                log.info("SUB_ORDER_BACKLOG_DRY_RUN: evaluatedAt={}, eligibleAutoCompletions={}, eligibleNoShows={}",
                        report.evaluatedAt(), report.eligibleAutoCompletions().size(), report.eligibleNoShows().size());
                for (var item : report.eligibleAutoCompletions()) {
                    log.info("SUB_ORDER_BACKLOG_DRY_RUN item: target={}, subOrderId={}, masterOrderId={}, slotId={}, currentStatus={}, slotDate={}, slotWindow={}->{}, slotEnd={}, masterStatus={}",
                            item.targetStatus(), item.subOrderId(), item.masterOrderId(), item.slotId(),
                            item.currentStatus(), item.slotDate(), item.slotStartTime(), item.slotEndTime(),
                            item.slotEndDateTime(), item.masterStatus());
                }
                for (var item : report.eligibleNoShows()) {
                    log.info("SUB_ORDER_BACKLOG_DRY_RUN item: target={}, subOrderId={}, masterOrderId={}, slotId={}, currentStatus={}, slotDate={}, slotWindow={}->{}, slotEnd={}, masterStatus={}",
                            item.targetStatus(), item.subOrderId(), item.masterOrderId(), item.slotId(),
                            item.currentStatus(), item.slotDate(), item.slotStartTime(), item.slotEndTime(),
                            item.slotEndDateTime(), item.masterStatus());
                }
                return;
            }
            int completedCount = autoCompleteSubOrdersUseCase.executeAll(now);
            if (completedCount > 0) {
                log.info("SubOrderAutoCompletionJob: Auto-completed {} sub-order(s) at {}", completedCount, now);
            }
        } catch (Exception e) {
            log.error("SubOrderAutoCompletionJob encountered an unhandled error", e);
        }
    }
}
