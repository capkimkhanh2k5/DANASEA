package com.danasea.backend.modules.weather.presentation.controllers;

import com.danasea.backend.modules.communication.application.usecases.SendNotificationUseCase;
import com.danasea.backend.modules.order.application.RefundProcessingService;
import com.danasea.backend.modules.order.domain.services.RefundPolicyEngine;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaRefundRepository;
import com.danasea.backend.modules.order.infrastructure.persistence.repositories.JpaSubOrderRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceSlotJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceRepository;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.modules.weather.application.services.WeatherBookingCancellationService;
import com.danasea.backend.modules.weather.application.services.WeatherSafetyMessageRenderer;
import com.danasea.backend.modules.weather.domain.services.WeatherRuleEngine;
import com.danasea.backend.modules.weather.infrastructure.persistence.WeatherSlotLock;
import com.danasea.backend.modules.weather.infrastructure.persistence.entities.SafetyRuleEvaluationJpaEntity;
import com.danasea.backend.modules.weather.infrastructure.persistence.repositories.JpaSafetyRuleEvaluationRepository;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.Builder;
import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@Slf4j
@RestController
@RequestMapping("/api/admin/weather-alerts")
@PreAuthorize("hasRole('ADMIN')")
public class AdminWeatherAlertController {

    private static final ObjectMapper OBJECT_MAPPER = JsonMapper.builder().build();
    private static final WeatherSafetyMessageRenderer DEFAULT_SAFETY_RENDERER =
            new WeatherSafetyMessageRenderer();

    private final JpaSafetyRuleEvaluationRepository evaluationRepository;
    @Autowired
    private WeatherBookingCancellationService weatherCancellation;
    @Autowired(required = false)
    private WeatherSafetyMessageRenderer weatherSafetyMessageRenderer;
    @Autowired
    private WeatherSlotLock weatherSlotLock;

    private final JpaSubOrderRepository subOrderRepository;
    private final JpaRefundRepository refundRepository;
    private final JpaServiceSlotRepository slotRepository;
    private final JpaServiceRepository serviceRepository;
    private final SendNotificationUseCase sendNotificationUseCase;
    private final RefundPolicyEngine refundPolicyEngine;
    private final RefundProcessingService refundProcessingService;

    @Autowired
    public AdminWeatherAlertController(
            JpaSafetyRuleEvaluationRepository evaluationRepository,
            JpaSubOrderRepository subOrderRepository,
            JpaRefundRepository refundRepository,
            JpaServiceSlotRepository slotRepository,
            JpaServiceRepository serviceRepository,
            SendNotificationUseCase sendNotificationUseCase,
            RefundPolicyEngine refundPolicyEngine,
            @Autowired(required = false) RefundProcessingService refundProcessingService
    ) {
        this.evaluationRepository = evaluationRepository;
        this.subOrderRepository = subOrderRepository;
        this.refundRepository = refundRepository;
        this.slotRepository = slotRepository;
        this.serviceRepository = serviceRepository;
        this.sendNotificationUseCase = sendNotificationUseCase;
        this.refundPolicyEngine = Objects.requireNonNull(refundPolicyEngine, "refundPolicyEngine");
        this.refundProcessingService = refundProcessingService;
    }

    public AdminWeatherAlertController(
            JpaSafetyRuleEvaluationRepository evaluationRepository,
            JpaSubOrderRepository subOrderRepository,
            JpaRefundRepository refundRepository,
            JpaServiceSlotRepository slotRepository,
            JpaServiceRepository serviceRepository,
            SendNotificationUseCase sendNotificationUseCase,
            RefundPolicyEngine refundPolicyEngine
    ) {
        this(evaluationRepository, subOrderRepository, refundRepository, slotRepository,
             serviceRepository, sendNotificationUseCase, refundPolicyEngine, null);
    }

    public AdminWeatherAlertController(
            JpaSafetyRuleEvaluationRepository evaluationRepository,
            JpaSubOrderRepository subOrderRepository,
            JpaRefundRepository refundRepository,
            JpaServiceSlotRepository slotRepository,
            JpaServiceRepository serviceRepository,
            SendNotificationUseCase sendNotificationUseCase
    ) {
        this(evaluationRepository, subOrderRepository, refundRepository, slotRepository,
             serviceRepository, sendNotificationUseCase, new RefundPolicyEngine(), null);
    }

    @Data
    @Builder
    public static class WeatherAlertResponse {
        private UUID id;
        private UUID serviceId;
        private String serviceName;
        private UUID slotId;
        private String slotDate;
        private String slotTime;
        private Boolean isSafe;
        private String status;
        private String alertLevel;
        private String warningMessage;
        private OffsetDateTime evaluatedAt;
        private int affectedBookingsCount;
        private Double peakWaveHeightM;
        private Double peakWindSpeedKmh;
        private Double peakWindGustKmh;
        private Double peakOceanCurrentMs;
        private Double minVisibilityM;
        private Integer severeWeatherCode;
    }

    public record ResolveAlertRequest(String action, String resolutionNote) {
    }

    private static final List<String> ACTIVE_STATUSES =
            List.of("AWAITING_ADMIN_RESOLUTION", "MONITORING_YELLOW");
    private static final List<String> ALL_STATUSES = List.of(
            "AWAITING_ADMIN_RESOLUTION",
            "MONITORING_YELLOW",
            "RESOLVED_CANCEL_AND_REFUND",
            "RESOLVED_DISMISSED",
            "AUTO_CANCELLED_FOR_SAFETY",
            "RESOLVED_SAFE");

    public ResponseEntity<List<WeatherAlertResponse>> getActiveWeatherAlerts() {
        return getActiveWeatherAlerts(false);
    }

    @GetMapping
    public ResponseEntity<List<WeatherAlertResponse>> getActiveWeatherAlerts(
            @RequestParam(name = "includeResolved", defaultValue = "false") boolean includeResolved) {
        List<SafetyRuleEvaluationJpaEntity> alerts;
        if (includeResolved) {
            alerts = evaluationRepository.findByStatusInOrderByEvaluatedAtDesc(ALL_STATUSES);
            if (alerts == null || alerts.isEmpty()) {
                alerts = evaluationRepository.findByStatusIn(ALL_STATUSES);
            }
        } else {
            alerts = evaluationRepository.findByStatusIn(ACTIVE_STATUSES);
        }
        alerts = alerts == null ? List.of() : alerts;

        Map<UUID, ServiceJpaEntity> services =
                serviceRepository.findAllById(alerts.stream()
                                .map(SafetyRuleEvaluationJpaEntity::getServiceId)
                                .filter(Objects::nonNull)
                                .collect(Collectors.toSet()))
                        .stream()
                        .collect(Collectors.toMap(
                                ServiceJpaEntity::getId,
                                Function.identity()));
        Map<UUID, ServiceSlotJpaEntity> slots =
                slotRepository.findAllById(alerts.stream()
                                .map(SafetyRuleEvaluationJpaEntity::getSlotId)
                                .filter(Objects::nonNull)
                                .collect(Collectors.toSet()))
                        .stream()
                        .collect(Collectors.toMap(
                                ServiceSlotJpaEntity::getId,
                                Function.identity()));

        List<WeatherAlertResponse> response = alerts.stream().map(alert -> {
            String sName = "Service " + alert.getServiceId();
            if (alert.getServiceId() != null) {
                var service = services.get(alert.getServiceId());
                sName = service != null && service.getName() != null ? service.getName() : sName;
            }

            String dateStr = "";
            String timeStr = "";
            int bookedCount = 0;
            if (alert.getSlotId() != null) {
                var slot = slots.get(alert.getSlotId());
                if (slot != null) {
                    dateStr = slot.getDate() != null ? slot.getDate().toString() : "";
                    timeStr = slot.getStartTime() != null ? slot.getStartTime().toString() : "";
                    bookedCount = slot.getBookedCount() != null ? slot.getBookedCount() : 0;
                }
            }

            return WeatherAlertResponse.builder()
                    .id(alert.getId())
                    .serviceId(alert.getServiceId())
                    .serviceName(sName)
                    .slotId(alert.getSlotId())
                    .slotDate(dateStr)
                    .slotTime(timeStr)
                    .isSafe(alert.getIsSafe())
                    .status(alert.getStatus())
                    .alertLevel(alert.getAlertLevel())
                    .warningMessage(localizeWarningMessage(alert))
                    .evaluatedAt(alert.getEvaluatedAt())
                    .affectedBookingsCount(bookedCount)
                    .peakWaveHeightM(alert.getPeakWaveHeightM())
                    .peakWindSpeedKmh(alert.getPeakWindSpeedKmh())
                    .peakWindGustKmh(alert.getPeakWindGustKmh())
                    .peakOceanCurrentMs(alert.getPeakOceanCurrentMs())
                    .minVisibilityM(alert.getMinVisibilityM())
                    .severeWeatherCode(alert.getSevereWeatherCode())
                    .build();
        }).collect(Collectors.toList());

        return ResponseEntity.ok(response);
    }

    @PostMapping("/{evaluationId}/resolve")
    @Transactional
    public ResponseEntity<Map<String, Object>> resolveAlert(
            @PathVariable UUID evaluationId,
            @RequestBody ResolveAlertRequest request) {

        if (request == null || request.action() == null || request.action().isBlank()) {
            throw new IllegalArgumentException("Resolution action is required.");
        }
        String action = request.action().trim().toUpperCase();
        if (!"CANCEL_AND_REFUND".equals(action) && !"DISMISSED".equals(action)) {
            throw new IllegalArgumentException("Resolution action must be CANCEL_AND_REFUND or DISMISSED.");
        }

        if (weatherSlotLock != null) {
            evaluationRepository.findSlotIdByEvaluationId(evaluationId).ifPresent(weatherSlotLock::acquire);
        }
        SafetyRuleEvaluationJpaEntity alert = evaluationRepository.findByIdForUpdate(evaluationId)
                .orElseThrow(() -> new IllegalArgumentException("Weather alert not found with ID: " + evaluationId));

        if ("AUTO_CANCELLED_FOR_SAFETY".equals(alert.getStatus())
                || (alert.getStatus() != null && alert.getStatus().startsWith("RESOLVED_"))) {
            return ResponseEntity.ok(Map.of(
                    "status", alert.getStatus(),
                    "evaluationId", evaluationId,
                    "message", "Cảnh báo thời tiết này đã được xử lý trước đó."));
        }
        int refundedCount = 0;
        String cleanNote = request.resolutionNote() != null ? request.resolutionNote().trim() : "";
        String noteSuffix = cleanNote.isEmpty() ? "" : " Ghi chú: " + cleanNote;

        if ("CANCEL_AND_REFUND".equals(action)) {
            if (alert.getSlotId() != null) {
                if (!weatherCancellation.closeDeparture(alert.getSlotId())) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Ca chạy đã được hủy bởi một luồng xử lý khác.");
                }
                for (var subOrder : subOrderRepository.findBySlotId(alert.getSlotId())) {
                    if (weatherCancellation.cancel(subOrder.getId(), alert.getSlotId(), evaluationId)) refundedCount++;
                }
            }

            // Mark alert as resolved
            alert.setStatus("RESOLVED_CANCEL_AND_REFUND");
            alert.setWarningMessage("Đã hủy ca chạy và hoàn tiền 100% do thời tiết xấu." + noteSuffix);
            evaluationRepository.save(alert);

            log.info("Admin resolved weather alert {}: CANCEL_AND_REFUND for {} sub-orders.", evaluationId,
                    refundedCount);
            return ResponseEntity.ok(Map.of(
                    "status", "RESOLVED_CANCEL_AND_REFUND",
                    "evaluationId", evaluationId,
                    "refundedOrdersCount", refundedCount,
                    "refundRequestsCount", refundedCount,
                    "message", "Đã hủy các đơn bị ảnh hưởng và tạo yêu cầu hoàn tiền 100% chờ đối tác xử lý."));
        } else {
            if (alert.getSlotId() != null && slotRepository.findById(alert.getSlotId())
                    .map(ServiceSlotJpaEntity::isWeatherCancelled).orElse(false)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Ca chạy đã hủy do thời tiết. Hãy hoàn tất xử lý hoàn tiền.");
            }
            // Dismiss alert: Tách trạng thái xử lý khỏi đánh giá an toàn, KHÔNG đặt isSafe=true
            alert.setStatus("RESOLVED_DISMISSED");
            alert.setWarningMessage("Admin đã bỏ qua cảnh báo (giữ nguyên trạng thái đánh giá khí tượng)." + noteSuffix);
            evaluationRepository.save(alert);

            return ResponseEntity.ok(Map.of(
                    "status", "RESOLVED_DISMISSED",
                    "evaluationId", evaluationId,
                    "message", "Đã bỏ qua cảnh báo. Trạng thái đánh giá khí tượng gốc vẫn được giữ nguyên."));
        }
    }

    private String localizeWarningMessage(SafetyRuleEvaluationJpaEntity alert) {
        if (alert == null) {
            return "";
        }
        String raw = alert.getWarningMessage();
        if (raw != null && raw.startsWith("[ADMIN RESOLVED]")) {
            String note = "";
            int noteIdx = raw.indexOf("Note:");
            if (noteIdx >= 0) {
                String extracted = raw.substring(noteIdx + "Note:".length()).trim();
                if (!extracted.isEmpty() && !"null".equalsIgnoreCase(extracted)) {
                    note = extracted;
                }
            }
            String noteSuffix = note.isEmpty() ? "" : " Ghi chú: " + note;
            if (raw.contains("Canceled and refunded")
                    || "RESOLVED_CANCEL_AND_REFUND".equals(alert.getStatus())) {
                return "Đã hủy ca chạy và hoàn tiền 100% do thời tiết xấu." + noteSuffix;
            }
            return "Admin đã bỏ qua cảnh báo (giữ nguyên trạng thái đánh giá khí tượng)." + noteSuffix;
        }
        if ("AUTO_CANCELLED_FOR_SAFETY".equals(alert.getStatus()) && raw != null
                && raw.startsWith("[AUTO-CANCELLED FOR SAFETY]")) {
            return "Ca chạy đã được tự động hủy do cảnh báo thời tiết đỏ chưa được xử lý.";
        }
        if ("RESOLVED_SAFE".equals(alert.getStatus()) && raw != null
                && raw.startsWith("Weather conditions have improved")) {
            return "Điều kiện thời tiết đã trở lại mức an toàn.";
        }
        if (alert.getStatus() != null
                && (alert.getStatus().startsWith("RESOLVED_") || "AUTO_CANCELLED_FOR_SAFETY".equals(alert.getStatus()))
                && raw != null
                && !raw.isBlank()
                && !raw.startsWith("DANGER ALERT:")
                && !raw.startsWith("CAUTION ALERT:")) {
            return raw;
        }
        List<WeatherRuleEngine.SafetyFinding> findings = parseFindings(alert.getFindingsJson());
        if (!findings.isEmpty()) {
            try {
                WeatherRuleEngine.SafetyEvaluationResult evalResult =
                        WeatherRuleEngine.SafetyEvaluationResult.builder()
                                .isSafe(!Boolean.FALSE.equals(alert.getIsSafe()))
                                .alertLevel(alert.getAlertLevel())
                                .warningMessage(raw)
                                .findings(findings)
                                .build();
                WeatherSafetyMessageRenderer renderer = weatherSafetyMessageRenderer != null
                        ? weatherSafetyMessageRenderer
                        : DEFAULT_SAFETY_RENDERER;
                String rendered = renderer.render(evalResult, SupportedLanguage.VI);
                if (rendered != null && !rendered.isBlank()) {
                    return rendered;
                }
            } catch (Exception ex) {
                log.debug("Could not localize weather alert findings for {}: {}", alert.getId(), ex.getMessage());
            }
        }
        return raw != null ? raw : "";
    }

    private List<WeatherRuleEngine.SafetyFinding> parseFindings(String findingsJson) {
        if (findingsJson == null || findingsJson.isBlank() || "[]".equals(findingsJson.trim())) {
            return List.of();
        }
        try {
            List<Map<String, Object>> rawList = OBJECT_MAPPER.readValue(
                    findingsJson, new TypeReference<>() {});
            if (rawList == null || rawList.isEmpty()) {
                return List.of();
            }
            return rawList.stream()
                    .filter(item -> item != null && item.get("code") != null)
                    .map(item -> {
                        String code = String.valueOf(item.get("code")).trim();
                        Object rawArgs = item.get("args");
                        Object[] args = rawArgs instanceof List<?> argList ? argList.toArray() : new Object[0];
                        return new WeatherRuleEngine.SafetyFinding(code, args);
                    })
                    .filter(f -> !f.code().isEmpty())
                    .toList();
        } catch (Exception ex) {
            log.debug("Failed to parse weather findings JSON: {}", ex.getMessage());
            return List.of();
        }
    }
}
