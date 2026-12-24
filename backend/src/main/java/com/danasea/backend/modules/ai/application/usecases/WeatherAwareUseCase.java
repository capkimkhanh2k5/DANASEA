package com.danasea.backend.modules.ai.application.usecases;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import com.danasea.backend.modules.ai.application.ports.TravelDataPort;
import com.danasea.backend.modules.ai.application.ports.TravelWeatherPort;
import com.danasea.backend.modules.ai.domain.models.TravelContext;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.Slot;
import com.danasea.backend.modules.service.infrastructure.persistence.entities.ServiceSlotJpaEntity;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaServiceSlotRepository;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import com.danasea.backend.shared.util.DisplayCodeFormatter;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class WeatherAwareUseCase {
    public record Alternative(UUID optionId, Slot slot, TravelWeatherPort.Assessment assessment) {}
    public record Result(UUID serviceId, UUID optionId, UUID slotId, TravelWeatherPort.Assessment assessment,
                         boolean bookingAuthorized, List<Alternative> alternatives, List<String> limitations,
                         String serviceCode, String slotCode) {
        public Result {
            if ((serviceCode == null || serviceCode.isBlank()) && serviceId != null) {
                serviceCode = DisplayCodeFormatter.format(serviceId, DisplayCodeFormatter.PREFIX_SERVICE);
            }
            if ((slotCode == null || slotCode.isBlank()) && slotId != null) {
                slotCode = DisplayCodeFormatter.format(slotId, DisplayCodeFormatter.PREFIX_SLOT);
            }
        }

        public Result(UUID serviceId, UUID optionId, UUID slotId, TravelWeatherPort.Assessment assessment,
                      boolean bookingAuthorized, List<Alternative> alternatives, List<String> limitations) {
            this(serviceId, optionId, slotId, assessment, bookingAuthorized, alternatives, limitations, null, null);
        }
    }
    private final DiscoverServicesUseCase discovery;
    private final TravelWeatherPort weather;
    @Autowired(required = false)
    private JpaServiceSlotRepository slotRepository;
    @Autowired(required = false)
    private TravelDataPort travelData;

    public Result execute(UUID serviceId, UUID optionId, UUID slotId, TravelContext context, SupportedLanguage language) {
        if (slotId == null) {
            throw new IllegalArgumentException("slotId is required");
        }
        if (serviceId == null || optionId == null || context == null) {
            return executeBySlotId(slotId, serviceId, optionId, context, language);
        }
        context.validateCurrentDates();
        var service = discovery.detail(serviceId, context, language);
        var option = service.options().stream().filter(candidate -> candidate.id().equals(optionId)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("The active option does not belong to the service"));
        var slot = option.slots().stream().filter(candidate -> candidate.id().equals(slotId)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("The slot is not currently bookable for the party and date range"));
        var assessment = weather.assess(service, slot);
        if (slot.date() != null && slot.date().isAfter(LocalDate.now(TravelContext.ZONE).plusDays(TravelContext.WEATHER_FORECAST_HORIZON_DAYS))) {
            return new Result(serviceId, optionId, slotId, assessment, false, List.of(),
                    List.of("OUT_OF_FORECAST_HORIZON_16D", "REVALIDATE_WEATHER_AND_INVENTORY_BEFORE_BOOKING"));
        }
        List<Alternative> alternatives = new ArrayList<>();
        if (!assessment.acceptable() || assessment.provisional() || "CAUTION".equalsIgnoreCase(assessment.status())) {
            int checked = 0;
            for (Slot candidate : option.slots()) {
                if (candidate.id().equals(slotId)) continue;
                if (checked++ >= 6 || alternatives.size() >= 3) break;
                var alternative = weather.assess(service, candidate);
                if (alternative.acceptable()) alternatives.add(new Alternative(optionId, candidate, alternative));
            }
        }
        return new Result(serviceId, optionId, slotId, assessment, false, List.copyOf(alternatives),
                List.of("ALTERNATIVES_WITHIN_REQUESTED_DATE_RANGE", "REVALIDATE_WEATHER_AND_INVENTORY_BEFORE_BOOKING"));
    }

    public Result executeBySlotId(UUID slotId, UUID hintServiceId, UUID hintOptionId, TravelContext optionalContext, SupportedLanguage language) {
        if (slotId == null) {
            throw new IllegalArgumentException("slotId is required");
        }
        if (slotRepository == null) {
            throw new IllegalArgumentException("Service, option and slot IDs are required");
        }
        ServiceSlotJpaEntity entity = slotRepository.findById(slotId)
                .orElseThrow(() -> new IllegalArgumentException("Slot not found: " + slotId));
        UUID resolvedServiceId = hintServiceId != null ? hintServiceId : entity.getServiceId();
        UUID resolvedOptionId = hintOptionId != null ? hintOptionId : entity.getOptionId();
        LocalDate slotDate = entity.getDate();
        LocalDate today = LocalDate.now(TravelContext.ZONE);
        SupportedLanguage effectiveLang = language == null ? SupportedLanguage.VI : language;
        int remaining = Math.max(0, (entity.getCapacity() != null ? entity.getCapacity() : 0)
                - (entity.getBookedCount() != null ? entity.getBookedCount() : 0));
        Slot rawSlot = new Slot(entity.getId(), slotDate, entity.getStartTime(), entity.getEndTime(), remaining);

        if (slotDate == null || slotDate.isBefore(today)) {
            var stale = new TravelWeatherPort.Assessment(
                    "STALE", false, true, "YELLOW",
                    "Forecast for this past slot is expired or stale; booking cannot be authorized.",
                    "STALE_OR_UNVERIFIED_FORECAST");
            return new Result(resolvedServiceId, resolvedOptionId, slotId, stale, false, List.of(),
                    List.of("STALE_OR_PAST_SLOT", "REVALIDATE_WEATHER_AND_INVENTORY_BEFORE_BOOKING"));
        }

        if (slotDate.isAfter(today.plusDays(TravelContext.WEATHER_FORECAST_HORIZON_DAYS))) {
            TravelWeatherPort.Assessment assessment;
            if (travelData != null && resolvedServiceId != null) {
                assessment = weather.assess(travelData.metadata(resolvedServiceId, effectiveLang), rawSlot);
            } else {
                assessment = new TravelWeatherPort.Assessment(
                        "WAITING_FOR_FORECAST", false, false, null,
                        "The slot is outside the direct 16-day forecast horizon", "OUT_OF_RANGE");
            }
            return new Result(resolvedServiceId, resolvedOptionId, slotId, assessment, false, List.of(),
                    List.of("OUT_OF_FORECAST_HORIZON_16D", "REVALIDATE_WEATHER_AND_INVENTORY_BEFORE_BOOKING"));
        }

        if (!slotDate.isAfter(today.plusDays(TravelContext.WEATHER_FORECAST_HORIZON_DAYS)) && resolvedServiceId != null) {
            try {
                int party = optionalContext != null ? optionalContext.partySize() : 1;
                TravelContext slotContext = new TravelContext(
                        optionalContext != null ? optionalContext.query() : "",
                        null, null, party,
                        slotDate, slotDate, LocalTime.MIDNIGHT, LocalTime.of(23, 59),
                        null, null, null, List.of(), 15, 3, false);
                var service = discovery.detail(resolvedServiceId, slotContext, effectiveLang);
                var matchedOption = service.options().stream()
                        .filter(opt -> resolvedOptionId == null || opt.id().equals(resolvedOptionId))
                        .filter(opt -> opt.slots().stream().anyMatch(s -> s.id().equals(slotId)))
                        .findFirst();
                if (matchedOption.isPresent()) {
                    var opt = matchedOption.get();
                    var slot = opt.slots().stream().filter(s -> s.id().equals(slotId)).findFirst().orElse(rawSlot);
                    var assessment = weather.assess(service, slot);
                    List<Alternative> alternatives = new ArrayList<>();
                    if (!assessment.acceptable() || assessment.provisional() || "CAUTION".equalsIgnoreCase(assessment.status())) {
                        int checked = 0;
                        for (Slot candidate : opt.slots()) {
                            if (candidate.id().equals(slotId)) continue;
                            if (checked++ >= 6 || alternatives.size() >= 3) break;
                            var alt = weather.assess(service, candidate);
                            if (alt.acceptable()) alternatives.add(new Alternative(opt.id(), candidate, alt));
                        }
                    }
                    return new Result(resolvedServiceId, opt.id(), slotId, assessment, false, List.copyOf(alternatives),
                            List.of("ALTERNATIVES_WITHIN_REQUESTED_DATE_RANGE", "REVALIDATE_WEATHER_AND_INVENTORY_BEFORE_BOOKING"));
                }
            } catch (RuntimeException ignored) {
                // Fall back to direct metadata-based weather assessment below (e.g. non-bookable/closed/unmapped option)
            }
        }

        if (travelData != null && resolvedServiceId != null) {
            var service = travelData.metadata(resolvedServiceId, effectiveLang);
            var assessment = weather.assess(service, rawSlot);
            return new Result(resolvedServiceId, resolvedOptionId, slotId, assessment, false, List.of(),
                    List.of("DIRECT_SLOT_WEATHER_ASSESSMENT", "REVALIDATE_WEATHER_AND_INVENTORY_BEFORE_BOOKING"));
        }
        throw new IllegalArgumentException("Service, option and slot IDs are required");
    }
}
