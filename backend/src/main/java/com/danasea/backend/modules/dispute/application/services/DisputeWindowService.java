package com.danasea.backend.modules.dispute.application.services;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;

import org.springframework.stereotype.Service;

import com.danasea.backend.modules.order.domain.models.SubOrderStatus;
import com.danasea.backend.modules.order.infrastructure.persistence.entities.SubOrderJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceSlotJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class DisputeWindowService {

    private static final int DISPUTE_WINDOW_DAYS = 7;

    public enum EligibilityCode {
        ELIGIBLE,
        INVALID_STATUS,
        NOT_STARTED_YET,
        WINDOW_EXPIRED
    }

    public record DisputeEligibility(
            EligibilityCode code,
            LocalDate experienceDate,
            LocalDateTime scheduledStart,
            long daysSinceExperience,
            int windowDays
    ) {}

    private final JpaServiceSlotRepository slotRepository;
    private final Clock clock;

    public static int filingWindowDays() {
        return DISPUTE_WINDOW_DAYS;
    }

    public DisputeWindow resolve(SubOrderJpaEntity subOrder) {
        LocalDateTime now = LocalDateTime.now(clock);
        ServiceSlotJpaEntity slot = subOrder.getSlotId() == null
                ? null : slotRepository.findById(subOrder.getSlotId()).orElse(null);
        if (slot != null && slot.getDate() != null) {
            LocalDateTime start = slot.getStartTime() == null ? null : slot.getDate().atTime(slot.getStartTime());
            return new DisputeWindow(slot.getDate(), start, now);
        }

        LocalDate experienceDate = subOrder.getCreatedAt() == null
                ? now.toLocalDate()
                : subOrder.getCreatedAt().atZoneSameInstant(clock.getZone()).toLocalDate();
        return new DisputeWindow(experienceDate, null, now);
    }

    public DisputeEligibility evaluate(SubOrderJpaEntity subOrder) {
        DisputeWindow window = resolve(subOrder);
        return evaluateEligibility(subOrder.getStatus(), window);
    }

    public static DisputeEligibility evaluateEligibility(
            SubOrderStatus status,
            LocalDate slotDate,
            LocalTime slotStartTime,
            OffsetDateTime fallbackCreatedAt,
            LocalDateTime now,
            ZoneId zone
    ) {
        ZoneId effectiveZone = zone == null ? ZoneId.of("Asia/Ho_Chi_Minh") : zone;
        LocalDateTime effectiveNow = now == null ? LocalDateTime.now(effectiveZone) : now;
        LocalDate experienceDate;
        LocalDateTime scheduledStart = null;
        if (slotDate != null) {
            experienceDate = slotDate;
            scheduledStart = slotStartTime == null ? null : slotDate.atTime(slotStartTime);
        } else if (fallbackCreatedAt != null) {
            experienceDate = fallbackCreatedAt.atZoneSameInstant(effectiveZone).toLocalDate();
        } else {
            experienceDate = effectiveNow.toLocalDate();
        }
        return evaluateEligibility(status, new DisputeWindow(experienceDate, scheduledStart, effectiveNow));
    }

    public static DisputeEligibility evaluateEligibility(SubOrderStatus status, DisputeWindow window) {
        long daysSince = window.experienceDate() == null
                ? 0L
                : ChronoUnit.DAYS.between(window.experienceDate(), window.now().toLocalDate());
        if (status != SubOrderStatus.COMPLETED
                && status != SubOrderStatus.CONFIRMED
                && status != SubOrderStatus.CHECKED_IN
                && status != SubOrderStatus.NO_SHOW) {
            return new DisputeEligibility(
                    EligibilityCode.INVALID_STATUS, window.experienceDate(), window.scheduledStart(),
                    daysSince, DISPUTE_WINDOW_DAYS);
        }
        if (status != SubOrderStatus.CHECKED_IN
                && status != SubOrderStatus.NO_SHOW
                && !window.hasStarted()) {
            return new DisputeEligibility(
                    EligibilityCode.NOT_STARTED_YET, window.experienceDate(), window.scheduledStart(),
                    daysSince, DISPUTE_WINDOW_DAYS);
        }
        if (window.isExpired()) {
            return new DisputeEligibility(
                    EligibilityCode.WINDOW_EXPIRED, window.experienceDate(), window.scheduledStart(),
                    daysSince, DISPUTE_WINDOW_DAYS);
        }
        return new DisputeEligibility(
                EligibilityCode.ELIGIBLE, window.experienceDate(), window.scheduledStart(),
                daysSince, DISPUTE_WINDOW_DAYS);
    }

    public record DisputeWindow(LocalDate experienceDate, LocalDateTime scheduledStart, LocalDateTime now) {
        public boolean hasStarted() {
            return scheduledStart == null ? !experienceDate.isAfter(now.toLocalDate()) : !scheduledStart.isAfter(now);
        }

        public boolean isExpired() {
            return now.toLocalDate().isAfter(experienceDate.plusDays(DISPUTE_WINDOW_DAYS));
        }
    }
}
