package com.danasea.backend.modules.ai;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.danasea.backend.modules.ai.application.ports.ConfirmationCardStorePort;
import com.danasea.backend.modules.ai.application.ports.TravelWeatherPort;
import com.danasea.backend.modules.ai.application.tools.RequestBookingConfirmationTool;
import com.danasea.backend.modules.ai.application.usecases.ConfirmBookingUseCase;
import com.danasea.backend.modules.ai.domain.models.ConfirmationCard;
import com.danasea.backend.modules.ai.domain.models.TravelContext;
import com.danasea.backend.modules.booking.application.dtos.*;
import com.danasea.backend.modules.booking.application.usecases.CancelBookingHoldUseCase;
import com.danasea.backend.modules.booking.application.usecases.CreateBookingHoldUseCase;
import com.danasea.backend.modules.booking.domain.models.BookingStatus;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.*;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;
import org.springframework.security.access.AccessDeniedException;

class NativeOptionBookingTest {
    private final ConfirmationCardStorePort store = mock(ConfirmationCardStorePort.class);
    private final AiCatalogReadApi catalog = mock(AiCatalogReadApi.class);
    private final CreateBookingHoldUseCase holds = mock(CreateBookingHoldUseCase.class);
    private final CancelBookingHoldUseCase cancel = mock(CancelBookingHoldUseCase.class);
    private final UUID serviceId = UUID.randomUUID(), optionId = UUID.randomUUID(), slotId = UUID.randomUUID(), conversation = UUID.randomUUID(), user = UUID.randomUUID();
    private final LocalDate date = LocalDate.now(TravelContext.ZONE).plusDays(1);
    private final BigDecimal unitPrice = new BigDecimal("500000");
    private ConfirmBookingUseCase confirm;
    private ConfirmationCard card;
    @BeforeEach void setup() {
        var option = new Option(optionId, "Private package", "PER_PACKAGE", unitPrice, 2, new BigDecimal("1000000"), "Guide",
                List.of(new Slot(slotId, date, LocalTime.of(9, 0), LocalTime.of(10, 0), 10)), 2);
        var svc = new PublishedService(serviceId, null, "Kayak", "Trip", null, "Kayak", "kayak", "Da Nang", 16.1, 108.2, 60,
                false, null, 0, List.of(option));
        when(catalog.find(eq(serviceId), any())).thenReturn(svc);
        card = ConfirmationCard.builder().id("card").conversationId(conversation).serviceId(serviceId).optionId(optionId).slotId(slotId)
                .participantsCount(3).quantity(2).participantsPerPackage(List.of(2, 1)).price(unitPrice).date(LocalDateTime.of(date, LocalTime.of(9, 0)).toString())
                .status(ConfirmationCard.STATUS_PENDING).createdAt(LocalDateTime.now()).build();
        confirm = new ConfirmBookingUseCase(store, null, null, holds, cancel, null, catalog);
    }
    private void stored() {
        when(store.findById("card")).thenReturn(Optional.of(card));
        when(store.tryAcquireProcessingLock(anyString(), any())).thenReturn(Optional.of("lock"));
    }
    @Test void confirmationCardUsesLiveOptionPriceAndPackageCountWithoutCreatingHold() throws Exception {
        var tool = new RequestBookingConfirmationTool(JsonMapper.builder().build(), store, null, null, catalog);
        var output = JsonMapper.builder().build().readTree(tool.execute("""
                {"service_id":"%s","option_id":"%s","slot_id":"%s","date":"%s","participants":3}
                """.formatted(serviceId, optionId, slotId, date), conversation));
        assertThat(output.path("quantity").asInt()).isEqualTo(2);
        assertThat(output.path("participants").asInt()).isEqualTo(3);
        assertThat(output.path("partyTotal").decimalValue()).isEqualByComparingTo("1000000");
        verify(store).save(argThat(c -> c.getOptionId().equals(optionId) && c.getParticipantsCount() == 3));
        verifyNoInteractions(holds);
    }
    @Test void customerConfirmationPassesActualOptionAndParticipantsToNativeHold() {
        stored();
        UUID bookingId = UUID.randomUUID();
        when(holds.execute(any())).thenReturn(new BookingHoldResult(bookingId, user, BookingStatus.HOLD, new BigDecimal("1000000"),
                OffsetDateTime.now().plusMinutes(15), List.of(), OffsetDateTime.now()));
        assertThat(confirm.execute("card", user, "session", conversation).get("bookingId")).isEqualTo(bookingId);
        var command = ArgumentCaptor.forClass(CreateBookingHoldCommand.class);
        verify(holds).execute(command.capture());
        assertThat(command.getValue().items()).containsExactly(new BookingHoldItemDto(slotId, 1, optionId, 2), new BookingHoldItemDto(slotId, 1, optionId, 1));
        verifyNoInteractions(cancel);
    }
    @Test void priceRaceCompensatesHoldAndRequiresNewCustomerConfirmation() {
        stored(); UUID bookingId = UUID.randomUUID();
        when(holds.execute(any())).thenReturn(new BookingHoldResult(bookingId, user, BookingStatus.HOLD, new BigDecimal("1100000"),
                OffsetDateTime.now().plusMinutes(15), List.of(), OffsetDateTime.now()));
        assertThat(confirm.execute("card", user, "session", conversation).get("status")).isEqualTo("refresh_required");
        verify(cancel).execute(new CancelBookingHoldCommand(bookingId, user));
        assertThat(card.getStatus()).isEqualTo(ConfirmationCard.STATUS_CANCELLED);
    }
    @Test void successfulConfirmationRetryReturnsStoredHoldAndNeverCreatesAnotherHold() {
        stored(); UUID bookingId = UUID.randomUUID();
        when(holds.execute(any())).thenReturn(new BookingHoldResult(bookingId, user, BookingStatus.HOLD, new BigDecimal("1000000"),
                OffsetDateTime.now().plusMinutes(15), List.of(), OffsetDateTime.now()));
        var first = confirm.execute("card", user, "session", conversation);
        var retry = confirm.execute("card", user, "session", conversation);
        assertThat(retry).isEqualTo(first);
        verify(holds, times(1)).execute(any());
        assertThatThrownBy(() -> confirm.execute("card", UUID.randomUUID(), "session", conversation))
                .isInstanceOf(AccessDeniedException.class);
    }
    @Test void legacyCardWithoutOptionCannotHoldInventoryInProductionPath() {
        stored(); card.setOptionId(null);
        assertThat(confirm.execute("card", user, "session", conversation).get("status")).isEqualTo("refresh_required");
        verifyNoInteractions(holds); verify(catalog, never()).find(any(), any());
    }
    @Test void confirmationToolAttachesWeatherTierAndAssessmentAcross90DayHorizon() throws Exception {
        TravelWeatherPort weatherPort = mock(TravelWeatherPort.class);
        var tool = new RequestBookingConfirmationTool(JsonMapper.builder().build(), store, null, null, catalog);
        tool.setTravelWeatherPort(weatherPort);
        LocalDate today = LocalDate.now(TravelContext.ZONE);

        // Day 1 -> FULL_FORECAST + GREEN
        LocalDate day1 = today.plusDays(1);
        when(weatherPort.assess(any(), any())).thenReturn(
                new TravelWeatherPort.Assessment("ACCEPTABLE", true, false, "GREEN", null, "FULL"));
        var outDay1 = JsonMapper.builder().build().readTree(tool.execute("""
                {"service_id":"%s","option_id":"%s","slot_id":"%s","date":"%s","participants":3}
                """.formatted(serviceId, optionId, slotId, day1), conversation));
        assertThat(outDay1.path("weatherForecastTier").asText()).isEqualTo("FULL_FORECAST");
        assertThat(outDay1.path("weatherAssessment").path("alertLevel").asText()).isEqualTo("GREEN");
        assertThat(outDay1.path("weatherAssessment").path("provisional").asBoolean()).isFalse();

        // Day 12 -> PROVISIONAL_9_TO_16_DAYS + provisional=true
        LocalDate day12 = today.plusDays(12);
        UUID slot12 = UUID.randomUUID();
        var opt12 = new Option(optionId, "Private package", "PER_PACKAGE", unitPrice, 1, unitPrice, "Guide",
                List.of(new Slot(slot12, day12, LocalTime.of(9, 0), LocalTime.of(10, 0), 10)), 2);
        when(catalog.find(eq(serviceId), any())).thenReturn(new PublishedService(
                serviceId, null, "Kayak", "Trip", null, "Kayak", "kayak", "Da Nang", 16.1, 108.2, 60,
                true, null, 0, List.of(opt12)));
        when(weatherPort.assess(any(), any())).thenReturn(
                new TravelWeatherPort.Assessment("PROVISIONAL", true, true, "GREEN", "Estimated", "ESTIMATED"));
        var outDay12 = JsonMapper.builder().build().readTree(tool.execute("""
                {"service_id":"%s","option_id":"%s","slot_id":"%s","date":"%s","participants":2}
                """.formatted(serviceId, optionId, slot12, day12), conversation));
        assertThat(outDay12.path("weatherForecastTier").asText()).isEqualTo("PROVISIONAL_9_TO_16_DAYS");
        assertThat(outDay12.path("weatherAssessment").path("provisional").asBoolean()).isTrue();

        // Day 30 -> WAITING_FOR_FORECAST_BEYOND_16_DAYS, still creates card
        LocalDate day30 = today.plusDays(30);
        UUID slot30 = UUID.randomUUID();
        var opt30 = new Option(optionId, "Private package", "PER_PACKAGE", unitPrice, 1, unitPrice, "Guide",
                List.of(new Slot(slot30, day30, LocalTime.of(9, 0), LocalTime.of(10, 0), 10)), 2);
        when(catalog.find(eq(serviceId), any())).thenReturn(new PublishedService(
                serviceId, null, "Kayak", "Trip", null, "Kayak", "kayak", "Da Nang", 16.1, 108.2, 60,
                true, null, 0, List.of(opt30)));
        when(weatherPort.assess(any(), any())).thenReturn(
                new TravelWeatherPort.Assessment("WAITING_FOR_FORECAST", false, false, null, "Out of range", null));
        var outDay30 = JsonMapper.builder().build().readTree(tool.execute("""
                {"service_id":"%s","option_id":"%s","slot_id":"%s","date":"%s","participants":2}
                """.formatted(serviceId, optionId, slot30, day30), conversation));
        assertThat(outDay30.path("status").asText()).isEqualTo("CONFIRMATION_PENDING");
        assertThat(outDay30.path("weatherForecastTier").asText()).isEqualTo("WAITING_FOR_FORECAST_BEYOND_16_DAYS");
        assertThat(outDay30.path("weatherAssessment").path("status").asText()).isEqualTo("WAITING_FOR_FORECAST");

        // Day 91 -> rejected with DATE_OUT_OF_BOOKING_HORIZON
        LocalDate day91 = today.plusDays(91);
        var outDay91 = JsonMapper.builder().build().readTree(tool.execute("""
                {"service_id":"%s","option_id":"%s","slot_id":"%s","date":"%s","participants":2}
                """.formatted(serviceId, optionId, slot30, day91), conversation));
        assertThat(outDay91.path("error").asText()).isEqualTo("DATE_OUT_OF_BOOKING_HORIZON");
    }

    @Test void confirmationToolRejectsRedUnsafeSlotWithAlternativesWithoutSavingCard() throws Exception {
        TravelWeatherPort weatherPort = mock(TravelWeatherPort.class);
        var tool = new RequestBookingConfirmationTool(JsonMapper.builder().build(), store, null, null, catalog);
        tool.setTravelWeatherPort(weatherPort);
        LocalDate day1 = LocalDate.now(TravelContext.ZONE).plusDays(1);
        LocalDate day2 = LocalDate.now(TravelContext.ZONE).plusDays(2);
        UUID altSlotId = UUID.randomUUID();
        var opt = new Option(optionId, "Private package", "PER_PACKAGE", unitPrice, 1, unitPrice, "Guide",
                List.of(
                        new Slot(slotId, day1, LocalTime.of(9, 0), LocalTime.of(10, 0), 10),
                        new Slot(altSlotId, day2, LocalTime.of(9, 0), LocalTime.of(10, 0), 10)),
                2);
        when(catalog.find(eq(serviceId), any())).thenReturn(new PublishedService(
                serviceId, null, "Kayak", "Trip", null, "Kayak", "kayak", "Da Nang", 16.1, 108.2, 60,
                true, null, 0, List.of(opt)));
        when(weatherPort.assess(any(), any())).thenAnswer(invocation -> {
            Slot assessed = invocation.getArgument(1);
            if (assessed != null && assessed.id().equals(slotId)) {
                return new TravelWeatherPort.Assessment("UNSAFE", false, false, "RED", "Sóng lớn nguy hiểm", "FULL");
            }
            return new TravelWeatherPort.Assessment("ACCEPTABLE", true, false, "GREEN", null, "FULL");
        });

        var out = JsonMapper.builder().build().readTree(tool.execute("""
                {"service_id":"%s","option_id":"%s","slot_id":"%s","date":"%s","participants":2}
                """.formatted(serviceId, optionId, slotId, day1), conversation));

        assertThat(out.path("error").asText()).isEqualTo("SLOT_WEATHER_UNSAFE");
        assertThat(out.path("weatherForecastTier").asText()).isEqualTo("FULL_FORECAST");
        assertThat(out.path("weatherAssessment").path("alertLevel").asText()).isEqualTo("RED");
        assertThat(out.path("alternativeSlots").size()).isEqualTo(1);
        assertThat(out.path("alternativeSlots").get(0).path("slotId").asText()).isEqualTo(altSlotId.toString());
        verify(store, never()).save(any());
    }

    @Test void confirmBookingUseCaseBlocksRedUnsafeSlotBeforeCreatingHold() {
        stored();
        TravelWeatherPort weatherPort = mock(TravelWeatherPort.class);
        var opt = new Option(optionId, "Private package", "PER_PACKAGE", unitPrice, 2, new BigDecimal("1000000"), "Guide",
                List.of(new Slot(slotId, date, LocalTime.of(9, 0), LocalTime.of(10, 0), 10)), 2);
        when(catalog.find(eq(serviceId), any())).thenReturn(new PublishedService(
                serviceId, null, "Kayak", "Trip", null, "Kayak", "kayak", "Da Nang", 16.1, 108.2, 60,
                true, null, 0, List.of(opt)));
        when(weatherPort.assess(any(), any())).thenReturn(
                new TravelWeatherPort.Assessment("UNSAFE", false, false, "RED", "Biển động mạnh", "FULL"));
        confirm.setTravelWeatherPort(weatherPort);

        var result = confirm.execute("card", user, "session", conversation);

        assertThat(result.get("status")).isEqualTo("weather_unsafe");
        assertThat(result.get("reason")).isEqualTo("SLOT_WEATHER_UNSAFE");
        assertThat(card.getStatus()).isEqualTo(ConfirmationCard.STATUS_CANCELLED);
        verifyNoInteractions(holds);
    }

    @Test void confirmBookingUseCaseFailsClosedWhenWeatherCheckThrows() {
        stored();
        TravelWeatherPort weatherPort = mock(TravelWeatherPort.class);
        var opt = new Option(optionId, "Private package", "PER_PACKAGE", unitPrice, 2, new BigDecimal("1000000"), "Guide",
                List.of(new Slot(slotId, date, LocalTime.of(9, 0), LocalTime.of(10, 0), 10)), 2);
        when(catalog.find(eq(serviceId), any())).thenReturn(new PublishedService(
                serviceId, null, "Kayak", "Trip", null, "Kayak", "kayak", "Da Nang", 16.1, 108.2, 60,
                true, null, 0, List.of(opt)));
        when(weatherPort.assess(any(), any())).thenThrow(new RuntimeException("Open-Meteo timeout"));
        confirm.setTravelWeatherPort(weatherPort);

        var result = confirm.execute("card", user, "session", conversation);

        assertThat(result.get("status")).isEqualTo("weather_unverified");
        assertThat(result.get("reason")).isEqualTo("WEATHER_UNVERIFIED");
        verifyNoInteractions(holds);
    }

    @Test void confirmationToolFallsBackToWaitingForForecastWhenWeatherThrowsBeyond16Days() throws Exception {
        TravelWeatherPort weatherPort = mock(TravelWeatherPort.class);
        var tool = new RequestBookingConfirmationTool(JsonMapper.builder().build(), store, null, null, catalog);
        tool.setTravelWeatherPort(weatherPort);
        LocalDate day30 = LocalDate.now(TravelContext.ZONE).plusDays(30);
        UUID slot30 = UUID.randomUUID();
        var opt30 = new Option(optionId, "Private package", "PER_PACKAGE", unitPrice, 1, unitPrice, "Guide",
                List.of(new Slot(slot30, day30, LocalTime.of(9, 0), LocalTime.of(10, 0), 10)), 2);
        when(catalog.find(eq(serviceId), any())).thenReturn(new PublishedService(
                serviceId, null, "Kayak", "Trip", null, "Kayak", "kayak", "Da Nang", 16.1, 108.2, 60,
                true, null, 0, List.of(opt30)));
        when(weatherPort.assess(any(), any())).thenThrow(new RuntimeException("weather upstream timeout"));

        var outDay30 = JsonMapper.builder().build().readTree(tool.execute("""
                {"service_id":"%s","option_id":"%s","slot_id":"%s","date":"%s","participants":2}
                """.formatted(serviceId, optionId, slot30, day30), conversation));

        assertThat(outDay30.path("status").asText()).isEqualTo("CONFIRMATION_PENDING");
        assertThat(outDay30.path("weatherForecastTier").asText()).isEqualTo("WAITING_FOR_FORECAST_BEYOND_16_DAYS");
        assertThat(outDay30.path("weatherAssessment").path("status").asText()).isEqualTo("WAITING_FOR_FORECAST");
    }

    @Test void multiItemConfirmationToolSavesSingleCardAndSumsTotals() throws Exception {
        TravelWeatherPort weatherPort = mock(TravelWeatherPort.class);
        when(weatherPort.assess(any(), any())).thenReturn(
                new TravelWeatherPort.Assessment("ACCEPTABLE", true, false, "GREEN", null, "FULL"));
        var tool = new RequestBookingConfirmationTool(JsonMapper.builder().build(), store, null, null, catalog);
        tool.setTravelWeatherPort(weatherPort);

        UUID service2 = UUID.randomUUID();
        UUID option2 = UUID.randomUUID();
        UUID slot2 = UUID.randomUUID();
        var opt2 = new Option(option2, "Standard ticket", "PER_PERSON", new BigDecimal("250000"), 4,
                new BigDecimal("1000000"), "Gear",
                List.of(new Slot(slot2, date, LocalTime.of(15, 0), LocalTime.of(17, 0), 10)), null);
        when(catalog.find(eq(service2), any())).thenReturn(new PublishedService(
                service2, null, "SUP Sunset", "Trip", null, "SUP", "sup", "Da Nang", 16.1, 108.2, 120,
                false, null, 0, List.of(opt2)));

        var out = JsonMapper.builder().build().readTree(tool.execute("""
                {
                  "items": [
                    {"service_id":"%s","option_id":"%s","slot_id":"%s","date":"%s","participants":3},
                    {"service_id":"%s","option_id":"%s","slot_id":"%s","date":"%s","participants":4}
                  ]
                }
                """.formatted(serviceId, optionId, slotId, date, service2, option2, slot2, date), conversation));

        assertThat(out.path("status").asText()).isEqualTo("CONFIRMATION_PENDING");
        assertThat(out.path("itemCount").asInt()).isEqualTo(2);
        assertThat(out.path("partyTotal").decimalValue()).isEqualByComparingTo("2000000");
        assertThat(out.path("totalParticipants").asInt()).isEqualTo(7);
        assertThat(out.path("items")).hasSize(2);
        assertThat(out.path("items").get(0).path("serviceName").asText()).isEqualTo("Kayak");
        assertThat(out.path("items").get(1).path("serviceName").asText()).isEqualTo("SUP Sunset");
        verify(store, times(1)).save(argThat(c -> c.isMultiItem()
                && c.getItems().size() == 2
                && c.getPrice().compareTo(new BigDecimal("2000000")) == 0));
        verifyNoInteractions(holds);
    }

    @Test void multiItemConfirmationToolRejectsIfAnySlotHasRedWeatherWithoutSavingCard() throws Exception {
        TravelWeatherPort weatherPort = mock(TravelWeatherPort.class);
        var tool = new RequestBookingConfirmationTool(JsonMapper.builder().build(), store, null, null, catalog);
        tool.setTravelWeatherPort(weatherPort);

        UUID service2 = UUID.randomUUID();
        UUID option2 = UUID.randomUUID();
        UUID slot2 = UUID.randomUUID();
        UUID altSlot2 = UUID.randomUUID();
        var opt2 = new Option(option2, "Standard ticket", "PER_PERSON", new BigDecimal("250000"), 4,
                new BigDecimal("1000000"), "Gear",
                List.of(
                        new Slot(slot2, date, LocalTime.of(15, 0), LocalTime.of(17, 0), 10),
                        new Slot(altSlot2, date.plusDays(1), LocalTime.of(15, 0), LocalTime.of(17, 0), 10)),
                null);
        when(catalog.find(eq(service2), any())).thenReturn(new PublishedService(
                service2, null, "SUP Sunset", "Trip", null, "SUP", "sup", "Da Nang", 16.1, 108.2, 120,
                true, null, 0, List.of(opt2)));
        when(weatherPort.assess(any(), any())).thenAnswer(invocation -> {
            Slot assessed = invocation.getArgument(1);
            if (assessed != null && assessed.id().equals(slot2)) {
                return new TravelWeatherPort.Assessment("UNSAFE", false, false, "RED", "Sóng lớn", "FULL");
            }
            return new TravelWeatherPort.Assessment("ACCEPTABLE", true, false, "GREEN", null, "FULL");
        });

        var out = JsonMapper.builder().build().readTree(tool.execute("""
                {
                  "items": [
                    {"service_id":"%s","option_id":"%s","slot_id":"%s","date":"%s","participants":3},
                    {"service_id":"%s","option_id":"%s","slot_id":"%s","date":"%s","participants":4}
                  ]
                }
                """.formatted(serviceId, optionId, slotId, date, service2, option2, slot2, date), conversation));

        assertThat(out.path("error").asText()).isEqualTo("SLOT_WEATHER_UNSAFE");
        assertThat(out.path("failedItemIndex").asInt()).isEqualTo(1);
        assertThat(out.path("serviceName").asText()).isEqualTo("SUP Sunset");
        assertThat(out.path("alternativeSlots")).hasSize(1);
        verify(store, never()).save(any());
    }

    @Test void confirmingMultiItemCardCreatesSingleCombinedNativeHold() {
        UUID service2 = UUID.randomUUID(), option2 = UUID.randomUUID(), slot2 = UUID.randomUUID();
        var opt2 = new Option(option2, "Standard", "PER_PERSON", new BigDecimal("250000"), 4,
                new BigDecimal("1000000"), "Gear",
                List.of(new Slot(slot2, date, LocalTime.of(15, 0), LocalTime.of(17, 0), 10)), null);
        when(catalog.find(eq(service2), any())).thenReturn(new PublishedService(
                service2, null, "SUP Sunset", "Trip", null, "SUP", "sup", "Da Nang", 16.1, 108.2, 120,
                false, null, 0, List.of(opt2)));

        ConfirmationCard multiCard = ConfirmationCard.builder()
                .id("multi-card")
                .conversationId(conversation)
                .price(new BigDecimal("2000000"))
                .quantity(2)
                .items(List.of(
                        ConfirmationCard.Item.builder()
                                .serviceId(serviceId).serviceName("Kayak").optionId(optionId).optionName("Private package")
                                .slotId(slotId).participantsCount(3).quantity(2).participantsPerPackage(List.of(2, 1))
                                .price(unitPrice).partyTotal(new BigDecimal("1000000"))
                                .date(LocalDateTime.of(date, LocalTime.of(9, 0)).toString()).build(),
                        ConfirmationCard.Item.builder()
                                .serviceId(service2).serviceName("SUP Sunset").optionId(option2).optionName("Standard")
                                .slotId(slot2).participantsCount(4).quantity(4).participantsPerPackage(List.of())
                                .price(new BigDecimal("250000")).partyTotal(new BigDecimal("1000000"))
                                .date(LocalDateTime.of(date, LocalTime.of(15, 0)).toString()).build()))
                .status(ConfirmationCard.STATUS_PENDING)
                .createdAt(LocalDateTime.now())
                .build();

        when(store.findById("multi-card")).thenReturn(Optional.of(multiCard));
        when(store.tryAcquireProcessingLock(anyString(), any())).thenReturn(Optional.of("lock"));
        UUID bookingId = UUID.randomUUID();
        when(holds.execute(any())).thenReturn(new BookingHoldResult(bookingId, user, BookingStatus.HOLD,
                new BigDecimal("2000000"), OffsetDateTime.now().plusMinutes(5), List.of(), OffsetDateTime.now()));

        var result = confirm.execute("multi-card", user, "session", conversation);

        assertThat(result.get("status")).isEqualTo("success");
        assertThat(result.get("bookingId")).isEqualTo(bookingId);
        var command = ArgumentCaptor.forClass(CreateBookingHoldCommand.class);
        verify(holds, times(1)).execute(command.capture());
        assertThat(command.getValue().items()).containsExactly(
                new BookingHoldItemDto(slotId, 1, optionId, 2),
                new BookingHoldItemDto(slotId, 1, optionId, 1),
                new BookingHoldItemDto(slot2, 4, option2, 4));
        assertThat(multiCard.getStatus()).isEqualTo(ConfirmationCard.STATUS_CONFIRMED);
    }

    @Test void multiItemConfirmationRequotesSingleUnifiedAlternativeCardWhenPriceChanges() {
        UUID service2 = UUID.randomUUID(), option2 = UUID.randomUUID(), slot2 = UUID.randomUUID();
        var opt2Updated = new Option(option2, "Standard", "PER_PERSON", new BigDecimal("300000"), 4,
                new BigDecimal("1200000"), "Gear",
                List.of(new Slot(slot2, date, LocalTime.of(15, 0), LocalTime.of(17, 0), 10)), null);
        when(catalog.find(eq(service2), any())).thenReturn(new PublishedService(
                service2, null, "SUP Sunset", "Trip", null, "SUP", "sup", "Da Nang", 16.1, 108.2, 120,
                false, null, 0, List.of(opt2Updated)));

        ConfirmationCard multiCard = ConfirmationCard.builder()
                .id("multi-card")
                .conversationId(conversation)
                .price(new BigDecimal("2000000"))
                .quantity(2)
                .items(List.of(
                        ConfirmationCard.Item.builder()
                                .serviceId(serviceId).serviceName("Kayak").optionId(optionId)
                                .slotId(slotId).participantsCount(3).quantity(2).participantsPerPackage(List.of(2, 1))
                                .price(unitPrice).partyTotal(new BigDecimal("1000000"))
                                .date(LocalDateTime.of(date, LocalTime.of(9, 0)).toString()).build(),
                        ConfirmationCard.Item.builder()
                                .serviceId(service2).serviceName("SUP Sunset").optionId(option2)
                                .slotId(slot2).participantsCount(4).quantity(4).participantsPerPackage(List.of())
                                .price(new BigDecimal("250000")).partyTotal(new BigDecimal("1000000"))
                                .date(LocalDateTime.of(date, LocalTime.of(15, 0)).toString()).build()))
                .status(ConfirmationCard.STATUS_PENDING)
                .createdAt(LocalDateTime.now())
                .build();

        when(store.findById("multi-card")).thenReturn(Optional.of(multiCard));
        when(store.tryAcquireProcessingLock(anyString(), any())).thenReturn(Optional.of("lock"));

        var result = confirm.execute("multi-card", user, "session", conversation);

        assertThat(result.get("status")).isEqualTo("alternative_needed");
        assertThat(result.get("reason")).isEqualTo("PRICE_CHANGED");
        assertThat((BigDecimal) result.get("previousTotalAmount")).isEqualByComparingTo("2000000");
        assertThat((BigDecimal) result.get("newTotalAmount")).isEqualByComparingTo("2200000");
        ConfirmationCard replacement = (ConfirmationCard) result.get("newCard");
        assertThat(replacement.isMultiItem()).isTrue();
        assertThat(replacement.getItems()).hasSize(2);
        assertThat(multiCard.getStatus()).isEqualTo(ConfirmationCard.STATUS_CANCELLED);
        verifyNoInteractions(holds);
    }

    @Test void multiItemConfirmationBlocksHoldIfAnyItemTurnsRedWeather() {
        UUID service2 = UUID.randomUUID(), option2 = UUID.randomUUID(), slot2 = UUID.randomUUID();
        var opt2 = new Option(option2, "Standard", "PER_PERSON", new BigDecimal("250000"), 4,
                new BigDecimal("1000000"), "Gear",
                List.of(new Slot(slot2, date, LocalTime.of(15, 0), LocalTime.of(17, 0), 10)), null);
        when(catalog.find(eq(service2), any())).thenReturn(new PublishedService(
                service2, null, "SUP Sunset", "Trip", null, "SUP", "sup", "Da Nang", 16.1, 108.2, 120,
                true, null, 0, List.of(opt2)));

        TravelWeatherPort weatherPort = mock(TravelWeatherPort.class);
        when(weatherPort.assess(any(), any())).thenAnswer(invocation -> {
            Slot assessed = invocation.getArgument(1);
            if (assessed != null && assessed.id().equals(slot2)) {
                return new TravelWeatherPort.Assessment("UNSAFE", false, false, "RED", "Gió giật", "FULL");
            }
            return new TravelWeatherPort.Assessment("ACCEPTABLE", true, false, "GREEN", null, "FULL");
        });
        confirm.setTravelWeatherPort(weatherPort);

        ConfirmationCard multiCard = ConfirmationCard.builder()
                .id("multi-card")
                .conversationId(conversation)
                .price(new BigDecimal("2000000"))
                .quantity(2)
                .items(List.of(
                        ConfirmationCard.Item.builder()
                                .serviceId(serviceId).serviceName("Kayak").optionId(optionId)
                                .slotId(slotId).participantsCount(3).quantity(2).participantsPerPackage(List.of(2, 1))
                                .price(unitPrice).partyTotal(new BigDecimal("1000000"))
                                .date(LocalDateTime.of(date, LocalTime.of(9, 0)).toString()).build(),
                        ConfirmationCard.Item.builder()
                                .serviceId(service2).serviceName("SUP Sunset").optionId(option2)
                                .slotId(slot2).participantsCount(4).quantity(4).participantsPerPackage(List.of())
                                .price(new BigDecimal("250000")).partyTotal(new BigDecimal("1000000"))
                                .date(LocalDateTime.of(date, LocalTime.of(15, 0)).toString()).build()))
                .status(ConfirmationCard.STATUS_PENDING)
                .createdAt(LocalDateTime.now())
                .build();

        when(store.findById("multi-card")).thenReturn(Optional.of(multiCard));
        when(store.tryAcquireProcessingLock(anyString(), any())).thenReturn(Optional.of("lock"));

        var result = confirm.execute("multi-card", user, "session", conversation);

        assertThat(result.get("status")).isEqualTo("weather_unsafe");
        assertThat(multiCard.getStatus()).isEqualTo(ConfirmationCard.STATUS_CANCELLED);
        verifyNoInteractions(holds);
    }
}
