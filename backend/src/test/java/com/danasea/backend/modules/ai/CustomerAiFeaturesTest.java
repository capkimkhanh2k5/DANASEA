package com.danasea.backend.modules.ai;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.access.AccessDeniedException;

import com.danasea.backend.modules.ai.application.dtos.TravelRequest;
import com.danasea.backend.modules.ai.application.ports.*;
import com.danasea.backend.modules.ai.application.usecases.*;
import com.danasea.backend.modules.ai.domain.exceptions.AiResourceNotFoundException;
import com.danasea.backend.modules.ai.domain.models.*;
import com.danasea.backend.modules.ai.domain.services.TravelQueryParser;
import com.danasea.backend.modules.ai.domain.services.TravelQueryParser.DayPart;
import com.danasea.backend.modules.operation.application.api.AiReviewReadApi.ReviewEvidence;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.*;
import com.danasea.backend.shared.i18n.SupportedLanguage;

class CustomerAiFeaturesTest {
    private final TravelDataPort data = mock(TravelDataPort.class);
    private final DecisionModelPort model = mock(DecisionModelPort.class);
    private final TravelWeatherPort weather = mock(TravelWeatherPort.class);
    private final ItineraryStorePort store = mock(ItineraryStorePort.class);
    private final LocalDate date = LocalDate.now(TravelContext.ZONE).plusDays(1);
    private final UUID owner = UUID.randomUUID();
    private DiscoverServicesUseCase discovery;
    private PlanItineraryUseCase planner;

    @BeforeEach void setup() {
        discovery = new DiscoverServicesUseCase(data, model, weather);
        planner = new PlanItineraryUseCase(discovery, weather, store);
        when(model.decide(any(), any())).thenAnswer(call -> DecisionResult.unavailable(call.getArgument(0), "TEST_UNAVAILABLE"));
    }

    private TravelContext context(String query, BigDecimal budget) {
        return new TravelContext(query, null, budget, 3, date, date, null, null,
                null, null, null, List.of(), 10, 3, false);
    }
    private PublishedService service(String name, String price, int hour, boolean slots) {
        Slot slot = new Slot(UUID.randomUUID(), date, LocalTime.of(hour, 0), LocalTime.of(hour + 1, 0), 10);
        Option option = new Option(UUID.randomUUID(), "Package", "PER_PACKAGE", new BigDecimal(price), 2,
                new BigDecimal(price).multiply(BigDecimal.TWO), "Guide", slots ? List.of(slot) : List.of());
        return new PublishedService(UUID.randomUUID(), UUID.randomUUID(), name, "Coastal trip", null, "Water sports", "water",
                "Da Nang", 16.1, 108.2, 60, false, new BigDecimal("4.5"), 3, List.of(option));
    }
    private DecisionResult noul(DecisionTask task, String key, double value) {
        return new DecisionResult(true, task.wireName(), "test", "test", "test", 1,
                Map.of(key, new DecisionResult.Answer("noul", null, null, value, null, Map.of())), null, true);
    }

    @Test void pricesAndAvailabilityRemainHardConstraintsWhenModelScoresEverythingHighly() {
        var cheap = service("Kayak", "100000", 9, true);
        when(data.search(any())).thenReturn(List.of(service("Expensive", "400000", 9, true), cheap,
                service("Unavailable", "10000", 9, false)));
        doReturn(new DecisionResult(true, "relevance", "test", "test", "test", 1,
                Map.of("relevance", new DecisionResult.Answer("score", null, 1.0, null, 3.0, Map.of())), null, true)).when(model).decide(eq(DecisionTask.RELEVANCE), any());
        var result = discovery.execute(context("", new BigDecimal("300000")), "RECOMMENDATION", SupportedLanguage.VI);
        assertThat(result.candidates()).hasSize(1);
        assertThat(result.candidates().getFirst().service().id()).isEqualTo(cheap.id());
        assertThat(result.candidates().getFirst().minimumPartyTotal()).isEqualByComparingTo("200000");
        verify(model, times(1)).decide(eq(DecisionTask.RELEVANCE), any());
    }
    @Test void perPersonBudgetIsConvertedToTotalAndExplicitTotalWins() {
        when(data.search(any())).thenReturn(List.of());
        assertThat(discovery.execute(context("dưới 200k mỗi người", null), "SEARCH", SupportedLanguage.VI).effectiveTotalBudget())
                .isEqualByComparingTo("600000");
        assertThat(discovery.execute(context("dưới 200k mỗi người", new BigDecimal("100000")), "SEARCH", SupportedLanguage.VI).effectiveTotalBudget())
                .isEqualByComparingTo("100000");
    }
    @Test void nearbyRequiresCoordinatesBeforeCatalogOrInference() {
        var result = discovery.execute(context("", null), "NEARBY", SupportedLanguage.VI);
        assertThat(result.status()).isEqualTo("NEEDS_INPUT");
        verifyNoInteractions(data, weather);
        verify(model, never()).decide(any(), any());
    }
    @Test void negativeActivityIsExcludedAndMultiActivityQueryDoesNotSelectArbitrarySingleCategory() {
        assertThat(TravelQueryParser.activityKeyword("SUP và kayak")).isNull();
        assertThat(TravelQueryParser.activityKeyword("Không SUP, tìm kayak")).isEqualTo("kayak");
        when(data.search(any())).thenReturn(List.of(service("SUP", "100000", 9, true), service("Kayak", "100000", 9, true)));
        assertThat(discovery.execute(context("không SUP", null), "SEARCH", SupportedLanguage.VI).candidates())
                .extracting(c -> c.service().name()).containsExactly("Kayak");
    }
    @Test void parserHandlesVietnameseCurrencyAndGroup() {
        assertThat(TravelQueryParser.budget("ngân sách 1.000.000 VND")).isEqualByComparingTo("1000000");
        assertThat(TravelQueryParser.budget("dưới 1,5 triệu")).isEqualByComparingTo("1500000");
        assertThat(TravelQueryParser.partySize("3 người ngày mai")).isEqualTo(3);
        assertThat(TravelQueryParser.partySize("Lập lịch cho hai vợ chồng ngày mai")).isEqualTo(2);
        assertThat(TravelQueryParser.partySize("Plan for four travelers")).isEqualTo(4);
        assertThat(TravelQueryParser.partySize("Lập lịch cho gia đình tôi")).isNull();
        assertThat(TravelQueryParser.mentionsCollectiveGroup("Lập lịch cho gia đình tôi")).isTrue();
        assertThat(TravelQueryParser.date("ngày mai")).isEqualTo(date);
    }

    @Test void plannerShortCircuitsOnNeedsInputWithoutCatalogSearchOrTomorrowFallback() {
        var req = new TravelRequest("Lập lịch cho gia đình tôi.", null, null, null,
                null, null, null, null, null, null, null, List.of(), null, null, false);
        var alternatives = planner.alternatives(req.context(), Set.of(), Set.of(), List.of(), SupportedLanguage.VI);
        assertThat(alternatives).hasSize(1);
        assertThat(alternatives.getFirst().plan().status()).isEqualTo("NEEDS_INPUT");
        assertThat(alternatives.getFirst().plan().unresolvedConstraints()).contains("REQUIRED_INPUT:PARTY_SIZE_REQUIRED");
        verifyNoInteractions(data, weather);
    }
    @Test void nonFiniteCoordinatesAndNullInterestsAreRejected() {
        assertThatThrownBy(() -> new TravelContext("", null, null, 1, date, date, null, null,
                Double.NaN, 108.0, null, List.of(), 10, 3, false)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new TravelContext("", null, null, 1, date, date, null, null,
                null, null, null, Arrays.asList((String) null), 10, 3, false)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void itineraryHonorsAggregateBudgetOverlapAndTransferTime() {
        var first = service("First", "100000", 9, true);
        var overlap = service("Overlap", "100000", 9, true);
        var second = service("Second", "100000", 11, true);
        var third = service("Third", "100000", 13, true);
        when(data.search(any())).thenReturn(List.of(first, overlap, second, third));
        when(weather.assess(any(), any())).thenReturn(new TravelWeatherPort.Assessment("NOT_REQUIRED", true, false, null, null, null));
        var plan = planner.propose(context("", new BigDecimal("400000")), Set.of(), Set.of(), SupportedLanguage.VI);
        assertThat(plan.items()).hasSize(2);
        assertThat(plan.totalPrice()).isEqualByComparingTo("400000");
        assertThat(plan.items().get(1).start()).isAfterOrEqualTo(plan.items().getFirst().end().plusMinutes(15));
        assertThat(plan.inventoryReserved()).isFalse();
    }
    @Test void unknownWeatherBlocksPlanAndProvisionalWeatherIsExplicit() {
        var svc = service("Kayak", "100000", 9, true);
        when(data.search(any())).thenReturn(List.of(svc));
        when(weather.assess(any(), any())).thenReturn(new TravelWeatherPort.Assessment("UNKNOWN", false, false, null, null, null));
        assertThat(planner.propose(context("", null), Set.of(), Set.of(), SupportedLanguage.VI).items()).isEmpty();
        when(weather.assess(any(), any())).thenReturn(new TravelWeatherPort.Assessment("ACCEPTABLE", true, true, "YELLOW", "Estimated", "ESTIMATED"));
        assertThat(planner.propose(context("", null), Set.of(), Set.of(), SupportedLanguage.VI).status()).isEqualTo("PROVISIONAL");
    }
    @Test void privateReplanRejectsForeignIdBeforeReadingCatalog() {
        UUID id = UUID.randomUUID();
        when(store.find(id, owner)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> planner.replan(id, owner, 0, context("", null), Set.of(), Set.of(), "CHANGE", SupportedLanguage.VI))
                .isInstanceOf(AiResourceNotFoundException.class);
        verifyNoInteractions(data, weather);
        verify(store, never()).replace(any(), any(), anyLong(), any());
    }
    @Test void historicalPlanCanBeReadButCannotBeUsedForNewSearch() {
        var past = new TravelContext("", null, null, 1, date.minusDays(3), date.minusDays(3), null, null,
                null, null, null, List.of(), 10, 3, false);
        assertThatThrownBy(past::validateCurrentDates).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void supportChecksOrderOwnershipBeforeModelOrCancellationPreview() {
        var orders = mock(CustomerOrderReadPort.class);
        var support = new CustomerSupportUseCase(orders, model);
        UUID id = UUID.randomUUID();
        when(orders.read(owner, id)).thenThrow(new AccessDeniedException("Foreign order"));
        assertThatThrownBy(() -> support.execute(owner, id, "Refund this", true)).isInstanceOf(AccessDeniedException.class);
        verify(model, never()).decide(any(), any());
        verify(orders, never()).previewCancellation(any(), any());
    }
    @Test void summariesUseRealRatingCountsAndNeverInventReviewsWhenEmpty() {
        var selector = mock(ReviewHighlightPort.class);
        var summary = new ReviewSummaryUseCase(data, model, selector);
        UUID id = UUID.randomUUID();
        when(data.reviews(id, 50)).thenReturn(List.of());
        assertThat(summary.execute(id, SupportedLanguage.VI).status()).isEqualTo("NO_REVIEWS");
        verifyNoInteractions(selector);
        var good = new ReviewEvidence(UUID.randomUUID(), id, 5, "Good guide", OffsetDateTime.now());
        var bad = new ReviewEvidence(UUID.randomUUID(), id, 1, "Late", OffsetDateTime.now());
        when(data.reviews(id, 50)).thenReturn(List.of(good, bad));
        when(data.reviewCount(id)).thenReturn(100L);
        when(selector.select(any(), any())).thenReturn(List.of());
        var result = summary.execute(id, SupportedLanguage.VI);
        assertThat(result.sampledAverageRating()).isEqualByComparingTo("3");
        assertThat(result.positiveExamples()).containsExactly(good);
        assertThat(result.negativeExamples()).containsExactly(bad);
        assertThat(result.exhaustive()).isFalse();
        assertThat(result.highlights()).containsExactly(good, bad);
    }
    @Test void backendRiskSignalsCannotBeClearedByModelNo() {
        var facts = mock(TransactionRiskReadPort.class);
        var cases = mock(AssessmentCaseStorePort.class);
        UUID id = UUID.randomUUID();
        when(facts.read(id)).thenReturn(new TransactionRiskReadPort.Facts(id, owner, 3, 1, 0, "PENDING"));
        doReturn(noul(DecisionTask.RISK, "needs_review", 0.01)).when(model).decide(eq(DecisionTask.RISK), any());
        new AnalyzeTransactionRiskUseCase(facts, model, cases).execute(owner, id, "");
        verify(cases).create(eq("TRANSACTION_RISK"), eq(id), eq(owner), eq("NEEDS_REVIEW"),
                argThat(e -> Boolean.FALSE.equals(e.get("fraudConfirmed"))), any());
    }
    @Test void moderationFallsBackToReviewAndContactRuleSurvivesModelFailure() {
        var cases = mock(AssessmentCaseStorePort.class);
        var result = new AssessTextUseCase(model, cases).execute(owner, "Call 0901234567", true);
        assertThat(result.reasonCodes()).contains("EXTERNAL_CONTACT_DETECTED", "MODEL_UNAVAILABLE");
        assertThat(result.status()).isEqualTo("NEEDS_REVIEW");
        assertThat(result.publicationAuthorized()).isFalse();
        assertThat(result.evidenceType()).isEqualTo("TEXT_ONLY");
    }
    @Test void nearbyUsesExactRadiusRatherThanOnlyBoundingBox() {
        var near = service("Near", "100000", 9, true);
        var far = new PublishedService(UUID.randomUUID(), near.vendorId(), "Far", "Trip", null, "Water", "water",
                "Far", 17.0, 109.0, 60, false, null, 0, near.options());
        var context = new TravelContext("", null, null, 3, date, date, null, null, 16.1, 108.2, 1.0,
                List.of(), 10, 3, false);
        when(data.search(any())).thenReturn(List.of(far, near));
        assertThat(discovery.execute(context, "NEARBY", SupportedLanguage.VI).candidates())
                .extracting(c -> c.service().id()).containsExactly(near.id());
    }
    @Test void weatherAdviceCannotUseAnotherOptionOrAnUnavailableSlot() {
        var service = service("Kayak", "100000", 9, true);
        when(data.find(eq(service.id()), any())).thenReturn(service);
        var advisor = new WeatherAwareUseCase(discovery, weather);
        assertThatThrownBy(() -> advisor.execute(service.id(), UUID.randomUUID(), service.options().getFirst().slots().getFirst().id(),
                context("", null), SupportedLanguage.VI)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> advisor.execute(service.id(), service.options().getFirst().id(), UUID.randomUUID(),
                context("", null), SupportedLanguage.VI)).isInstanceOf(IllegalArgumentException.class);
        verifyNoInteractions(weather);
    }


    @Test void paymentWarningDoesNotTriggerModelOnlyFlagsButSolicitationStillDoes() {
        var cases = mock(AssessmentCaseStorePort.class);
        doReturn(noul(DecisionTask.MODERATION, "external_payment", 0.68))
                .when(model).decide(eq(DecisionTask.MODERATION), any());
        var useCase = new AssessTextUseCase(model, cases);
        assertThat(useCase.execute(owner, "Không chuyển tiền ngoài DANASEA.", false).reasonCodes()).isEmpty();
        assertThat(useCase.execute(owner, "Vui lòng chuyển tiền ngoài DANASEA.", false).status()).isEqualTo("NEEDS_REVIEW");
        assertThat(useCase.execute(owner, "Không chuyển tiền ngoài DANASEA. Gọi 0901234567", false).reasonCodes())
                .contains("EXTERNAL_CONTACT_DETECTED");
    }

    @Test void searchAllowsUpTo90DaysWhilePlanningAllowsUpTo16Days() {
        LocalDate today = LocalDate.now(TravelContext.ZONE);
        var day16 = new TravelContext("", null, null, 1, today.plusDays(16), today.plusDays(16),
                null, null, null, null, null, List.of(), 10, 3, false);
        day16.validateCurrentDates();
        day16.validatePlanningDates();

        var day17 = new TravelContext("", null, null, 1, today.plusDays(17), today.plusDays(17),
                null, null, null, null, null, List.of(), 10, 3, false);
        day17.validateCurrentDates();
        assertThatThrownBy(day17::validatePlanningDates).isInstanceOf(IllegalArgumentException.class);

        var day30 = new TravelContext("", null, null, 1, today.plusDays(30), today.plusDays(30),
                null, null, null, null, null, List.of(), 10, 3, false);
        day30.validateCurrentDates();
        assertThatThrownBy(day30::validatePlanningDates).isInstanceOf(IllegalArgumentException.class);

        var day90 = new TravelContext("", null, null, 1, today.plusDays(90), today.plusDays(90),
                null, null, null, null, null, List.of(), 10, 3, false);
        day90.validateCurrentDates();

        var day91 = new TravelContext("", null, null, 1, today.plusDays(91), today.plusDays(91),
                null, null, null, null, null, List.of(), 10, 3, false);
        assertThatThrownBy(day91::validateCurrentDates).isInstanceOf(IllegalArgumentException.class);

        assertThatThrownBy(() -> new TravelContext("", null, null, 1, today.plusDays(10), today.plusDays(25),
                null, null, null, null, null, List.of(), 10, 3, false)).isInstanceOf(IllegalArgumentException.class);

        var requestDay30 = new TravelRequest("SUP", null, null, 1, today.plusDays(30), null,
                null, null, null, null, null, null, null, null, null);
        assertThat(requestDay30.context().from()).isEqualTo(today.plusDays(30));

        var requestDay91 = new TravelRequest("SUP", null, null, 1, today.plusDays(91), null,
                null, null, null, null, null, null, null, null, null);
        assertThatThrownBy(requestDay91::context).isInstanceOf(IllegalArgumentException.class);

        when(data.search(any())).thenReturn(List.of());
        assertThat(discovery.execute(new TravelContext("", null, null, 1, today.plusDays(12), today.plusDays(12),
                null, null, null, null, null, List.of(), 10, 3, false), "SEARCH", SupportedLanguage.VI).limitations())
                .contains("WEATHER_FORECAST_PROVISIONAL_DAYS_9_TO_16")
                .doesNotContain("WEATHER_FORECAST_UNAVAILABLE_BEYOND_16_DAYS");
        assertThat(discovery.execute(day30, "SEARCH", SupportedLanguage.VI).limitations())
                .contains("WEATHER_FORECAST_UNAVAILABLE_BEYOND_16_DAYS")
                .doesNotContain("WEATHER_FORECAST_PROVISIONAL_DAYS_9_TO_16");
    }

    @Test void parserExtractsMaxActivitiesAndTravelRequestAppliesDefaultAndOverride() {
        assertThat(TravelQueryParser.maxActivities("tối đa 4 hoạt động")).isEqualTo(4);
        assertThat(TravelQueryParser.maxActivities("toi da 4 hoat dong")).isEqualTo(4);
        assertThat(TravelQueryParser.maxActivities("4 hoạt động trong ngày")).isEqualTo(4);
        assertThat(TravelQueryParser.maxActivities("max 4 activities")).isEqualTo(4);
        assertThat(TravelQueryParser.maxActivities("up to 4 activities")).isEqualTo(4);
        assertThat(TravelQueryParser.maxActivities("tối đa 9 hoạt động")).isEqualTo(5);
        assertThat(TravelQueryParser.maxActivities("ngân sách tối đa 2 triệu")).isNull();

        var parsed = new TravelRequest("Trong một ngày, chọn tối đa 4 hoạt động nhưng không lặp lại cùng dịch vụ.",
                null, null, 2, date, date, null, null, null, null, null, null, null, null, null).context();
        assertThat(parsed.maxActivities()).isEqualTo(4);

        var explicit = new TravelRequest("tối đa 4 hoạt động",
                null, null, 2, date, date, null, null, null, null, null, null, null, 2, null).context();
        assertThat(explicit.maxActivities()).isEqualTo(2);

        var defaulted = new TravelRequest("chèo SUP",
                null, null, 2, date, date, null, null, null, null, null, null, null, null, null).context();
        assertThat(defaulted.maxActivities()).isEqualTo(3);
    }

    @Test void supSearchExcludesKayakInSharedCategoryAndSupportFalseMatches() {
        Slot supSlot = new Slot(UUID.randomUUID(), date, LocalTime.of(9, 0), LocalTime.of(10, 0), 10);
        Option supOpt = new Option(UUID.randomUUID(), "SUP", "PER_PERSON", new BigDecimal("200000"), 3, new BigDecimal("600000"), "", List.of(supSlot));
        var sup = new PublishedService(UUID.randomUUID(), UUID.randomUUID(), "Chèo SUP bình minh Mân Thái", "Trải nghiệm chèo SUP",
                null, "Chèo SUP & Kayak", "cheo-sup-kayak", "Mân Thái", 16.086, 108.250, 60, false, new BigDecimal("4.8"), 10, List.of(supOpt));
        var kayak = new PublishedService(UUID.randomUUID(), UUID.randomUUID(), "Chèo thuyền Kayak Bãi Rạng", "Hỗ trợ support khách du lịch",
                null, "Chèo SUP & Kayak", "cheo-sup-kayak", "Sơn Trà", 16.106, 108.277, 60, false, new BigDecimal("4.9"), 10, List.of(supOpt));
        var supportOnly = new PublishedService(UUID.randomUUID(), UUID.randomUUID(), "Dịch vụ Support Tour", "Support customer",
                null, "Other", "other", "Đà Nẵng", 16.07, 108.22, 60, false, new BigDecimal("4.9"), 10, List.of(supOpt));
        when(data.search(any())).thenReturn(List.of(kayak, supportOnly, sup));
        var req = new TravelRequest("Tôi muốn tìm các dịch vụ chèo SUP tại Đà Nẵng vào ngày mai.", null, null, 3,
                date, date, null, null, null, null, null, null, null, null, null).context();
        var result = discovery.execute(req, "SEARCH", SupportedLanguage.VI);
        assertThat(result.candidates()).extracting(c -> c.service().id()).containsExactly(sup.id());
    }

    @Test void nonSwimmerAndNoDeepDivingExcludesDivingWithoutBreakingGentleTours() {
        assertThat(TravelQueryParser.includedActivities("Tôi đi Đà Nẵng lần đầu")).isEmpty();
        assertThat(TravelQueryParser.excludedActivities("Tôi muốn trải nghiệm nhẹ nhàng, không biết bơi và không thích lặn sâu"))
                .containsExactly("lan");

        Slot slot = new Slot(UUID.randomUUID(), date, LocalTime.of(9, 0), LocalTime.of(10, 0), 10);
        Option opt = new Option(UUID.randomUUID(), "Std", "PER_PERSON", new BigDecimal("200000"), 2, new BigDecimal("400000"), "", List.of(slot));
        var diving = new PublishedService(UUID.randomUUID(), UUID.randomUUID(), "Lặn ngắm san hô Sơn Trà", "Lặn biển",
                null, "Lặn biển", "lan-bien", "Sơn Trà", 16.10, 108.27, 60, false, null, 0, List.of(opt));
        var scuba = new PublishedService(UUID.randomUUID(), UUID.randomUUID(), "Scuba Diving Bãi Nam", "Lặn sâu",
                null, "Diving", "scuba-diving", "Sơn Trà", 16.10, 108.27, 60, false, null, 0, List.of(opt));
        var gentle = new PublishedService(UUID.randomUUID(), UUID.randomUUID(), "Du thuyền ngắm cảnh Island View", "Nhẹ nhàng",
                null, "Du thuyền", "du-thuyen", "Sông Hàn", 16.07, 108.22, 60, false, null, 0, List.of(opt));
        when(data.search(any())).thenReturn(List.of(diving, scuba, gentle));

        var req = new TravelRequest("Tôi muốn trải nghiệm nhẹ nhàng, không biết bơi và không thích lặn sâu",
                null, null, 2, date, date, null, null, null, null, null, null, null, null, null).context();
        var result = discovery.execute(req, "SEARCH", SupportedLanguage.VI);
        assertThat(result.status()).isEqualTo("AVAILABLE");
        assertThat(result.limitations()).contains("PARTICIPATION_REQUIREMENTS_NEED_VENDOR_VERIFICATION");
        assertThat(result.candidates()).extracting(c -> c.service().id()).containsExactly(gentle.id());
    }

    @Test void multiAreaRecommendationWidensCatalogQueryWhileKeepingSingleActivityStrict() {
        String u24Query = "Tôi muốn vừa chèo SUP ở Mân Thái vừa trải nghiệm biển Sơn Trà, hãy sắp xếp hợp lý";
        assertThat(TravelQueryParser.isMultiActivityOrMultiAreaRequest(u24Query)).isTrue();
        assertThat(TravelQueryParser.isMultiActivityOrMultiAreaRequest("Tôi muốn tìm các dịch vụ chèo SUP tại Đà Nẵng vào ngày mai.")).isFalse();

        when(data.search(any())).thenReturn(List.of());
        var u24Ctx = new TravelRequest(u24Query, null, null, 2, date, date, null, null, null, null, null, null, null, null, null).context();
        discovery.execute(u24Ctx, "RECOMMENDATION", SupportedLanguage.VI);
        verify(data).search(argThat(q -> q.keyword() == null && q.includedActivities().isEmpty()
                && q.rankingInterests().containsAll(List.of("sup", "man thai", "son tra"))));
    }

    @Test void undatedTodaySearchWidensToSevenDaysWhileExplicitTodayStaysStrict() {
        LocalDate today = LocalDate.now(TravelContext.ZONE);
        assertThat(TravelQueryParser.mentionsToday("Tôi đi Đà Nẵng lần đầu")).isFalse();
        assertThat(TravelQueryParser.mentionsToday("Hôm nay có tour nào không?")).isTrue();

        when(data.searchPage(any())).thenReturn(new SearchPage(List.of(), null, true, 0, List.of()));
        var undated = new TravelRequest("Tôi đi Đà Nẵng lần đầu", null, null, 1, today, today,
                null, null, null, null, null, null, null, null, null).context();
        var widened = discovery.execute(undated, "RECOMMENDATION", SupportedLanguage.VI);
        assertThat(widened.limitations()).contains("EXPANDED_DATE_WINDOW_UPCOMING_7D");
        assertThat(widened.context().to()).isEqualTo(today.plusDays(7));

        var explicit = new TravelRequest("Hôm nay đi chơi biển", null, null, 1, today, today,
                null, null, null, null, null, null, null, null, null).context();
        assertThat(explicit.criteria().unsupportedConstraints()).doesNotContain("EXPANDED_DATE_WINDOW_UPCOMING_7D");
        var strict = discovery.execute(explicit, "SEARCH", SupportedLanguage.VI);
        assertThat(strict.limitations()).doesNotContain("EXPANDED_DATE_WINDOW_UPCOMING_7D");
        assertThat(strict.context().to()).isEqualTo(today);
    }

    @Test void englishQueriesAndUsdBudgetsConvertUsingActiveExchangeRate() {
        TravelQueryParser.setUsdToVndRate(new BigDecimal("25775"));
        assertThat(TravelQueryParser.hasUsdBudget("Find a paddleboard tour under $20")).isTrue();
        assertThat(TravelQueryParser.budget("Find a paddleboard tour under $20")).isEqualByComparingTo("515500");
        assertThat(TravelQueryParser.budget("I have a budget of 50 USD for a sunset cruise")).isEqualByComparingTo("1288750");
        assertThat(TravelQueryParser.budget("under 30 dollars")).isEqualByComparingTo("773250");
        assertThat(TravelQueryParser.includedActivities("paddleboard or sunset cruise without snorkeling"))
                .containsExactly("du thuyen", "sup");
        assertThat(TravelQueryParser.excludedActivities("paddleboard without snorkeling or scuba diving"))
                .containsExactly("lan");

        var malformedUsd = new TravelRequest("Find tour under $40.00.0 for 2 guests", null, null, null,
                date, date, null, null, null, null, null, null, null, null, null).context();
        assertThat(malformedUsd.criteria().clarificationQuestions()).contains("BUDGET_REQUIRED");

        var manThaiSonTra = new TravelRequest("Tôi muốn vừa chèo SUP ở Mân Thái vừa trải nghiệm biển Sơn Trà, hãy sắp xếp hợp lý.",
                null, null, 2, date, date, null, null, null, null, null, null, null, null, null).context();
        assertThat(manThaiSonTra.criteria().unsupportedConstraints()).doesNotContain("PLACE_NAME_REQUIRES_COORDINATES");
    }

    @Test void assessTextDoesNotFlagRandomUuidAsVietnamesePhone() {
        var cases = mock(AssessmentCaseStorePort.class);
        var result = new AssessTextUseCase(model, cases)
                .execute(owner, "Kiểm tra đơn hàng 14ceea3b-a086-4975-854a-1bdbaedc8a1d giúp tôi", false);
        assertThat(result.contactMatches()).isEmpty();
        assertThat(result.reasonCodes()).doesNotContain("EXTERNAL_CONTACT_DETECTED");
    }

    @Test void naturalVietnameseBudgetPhrasesMorningAfternoonAndMultiActivityParseAccurately() {
        String vndPrompt = "Lên giúp mình lịch đi biển trong ngày hôm đó cho 2 người, có chèo SUP buổi sáng và thêm một hoạt động buổi chiều. Tổng ngân sách cho cả hai là 2 triệu việt nam đồng. Ghi giúp mình giờ bắt đầu, giờ kết thúc, giá từng hoạt động và tổng chi phí nhé.";
        String dongPrompt = "“Lên giúp mình lịch đi biển trong ngày hôm đó cho 2 người, có chèo SUP buổi sáng và thêm một hoạt động buổi chiều. Tổng ngân sách cho cả hai là 2 triệu đồng. Ghi giúp mình giờ bắt đầu, giờ kết thúc, giá từng hoạt động và tổng chi phí nhé.";

        for (String prompt : List.of(vndPrompt, dongPrompt)) {
            var ctx = new TravelRequest(prompt, null, null, null, date, date,
                    null, null, null, null, null, null, null, null, null).context();
            assertThat(ctx.totalBudget()).isEqualByComparingTo("2000000");
            assertThat(ctx.partySize()).isEqualTo(2);
            assertThat(ctx.dayStart()).isEqualTo(LocalTime.of(5, 0));
            assertThat(ctx.dayEnd()).isEqualTo(LocalTime.of(18, 30));
            assertThat(ctx.criteria().budgetBasis()).isEqualTo("TOTAL");
            assertThat(ctx.criteria().clarificationQuestions()).doesNotContain("BUDGET_REQUIRED");
            assertThat(ctx.criteria().defaultedFields()).doesNotContain("budgetBasis=TOTAL");
            assertThat(TravelQueryParser.isMultiActivityOrMultiAreaRequest(prompt)).isTrue();
            assertThat(TravelQueryParser.requestedDayParts(prompt))
                    .containsExactlyInAnyOrder(TravelQueryParser.DayPart.MORNING, TravelQueryParser.DayPart.AFTERNOON);
            assertThat(TravelQueryParser.activityDayParts(prompt))
                    .containsEntry("sup", TravelQueryParser.DayPart.MORNING);
        }

        assertThat(TravelQueryParser.times("Lên lịch buổi sáng cho 2 người"))
                .containsExactly(LocalTime.of(5, 0), LocalTime.of(12, 0));
        assertThat(TravelQueryParser.times("Lên lịch buổi chiều cho 2 người"))
                .containsExactly(LocalTime.of(12, 0), LocalTime.of(18, 30));
        assertThat(TravelQueryParser.times("Lên lịch buổi tối đi câu mực đêm"))
                .containsExactly(LocalTime.of(18, 0), LocalTime.of(22, 0));
        assertThat(TravelQueryParser.times("Chiều chơi dù bay rồi tối đi câu mực đêm"))
                .containsExactly(LocalTime.of(12, 0), LocalTime.of(22, 0));
        assertThat(TravelQueryParser.times("Lên lịch từ 7h sáng đến 5h chiều ngày mai"))
                .containsExactly(LocalTime.of(7, 0), LocalTime.of(17, 0));
        assertThat(TravelQueryParser.times("Lúc 8h tôi muốn đi SUP"))
                .containsExactly(LocalTime.of(8, 0), null);
        assertThat(TravelQueryParser.times("Lúc 8h tối muốn đi câu mực"))
                .containsExactly(LocalTime.of(20, 0), LocalTime.of(22, 0));
        assertThat(TravelQueryParser.times("Đặt Chèo SUP (suất 05:00) và Kayak DNOA (suất 08:00)"))
                .containsExactly(LocalTime.of(5, 0), null);
        assertThat(TravelQueryParser.times("Đặt 2 ca 09:30 và 15:00 ngày 31/12/2026"))
                .containsExactly(LocalTime.of(9, 30), null);
        assertThat(TravelQueryParser.requestedDayParts("Tổng ngân sách tối đa 2 triệu"))
                .isEmpty();
        assertThat(TravelQueryParser.requestedDayParts("Đổi sang buổi chiều"))
                .containsExactly(TravelQueryParser.DayPart.AFTERNOON);

        assertThat(TravelQueryParser.budget("Ngân sách cho 2 người là 2.000.000 việt nam đồng")).isEqualByComparingTo("2000000");
        assertThat(TravelQueryParser.budget("Ngân sách của nhóm khoảng 2 triệu")).isEqualByComparingTo("2000000");
        assertThat(TravelQueryParser.budget("Ngân sách tầm 1,5 triệu cho cả nhóm")).isEqualByComparingTo("1500000");
        assertThat(TravelQueryParser.budget("Ngân sách 2tr5")).isEqualByComparingTo("2500000");
        assertThat(TravelQueryParser.budget("Ngân sách 2tr50")).isEqualByComparingTo("2500000");
        assertThat(TravelQueryParser.budget("Ngân sách 2 triệu rưỡi")).isEqualByComparingTo("2500000");
        assertThat(TravelQueryParser.budget("Ngân sách 2 triệu 5")).isEqualByComparingTo("2500000");
        assertThat(TravelQueryParser.budget("Ngân sách 2 triệu 500k")).isEqualByComparingTo("2500000");
        assertThat(TravelQueryParser.budget("Ngân sách 2 triệu 2 người")).isEqualByComparingTo("2000000");
        assertThat(TravelQueryParser.budget("2 triệu đồng là tổng ngân sách cho cả hai")).isEqualByComparingTo("2000000");
        assertThat(TravelQueryParser.budget("Total budget for both is 2 million VND")).isEqualByComparingTo("2000000");
        assertThat(TravelQueryParser.budget("Budget for 2 people is 2,000,000 VND")).isEqualByComparingTo("2000000");
        assertThat(TravelQueryParser.budget("Mai đi biển ĐN 2 đứa, tầm 1tr5-2tr.")).isEqualByComparingTo("2000000");
        assertThat(TravelQueryParser.budget("Ngân sách khoảng 1tr5-2tr5 cho cả nhóm")).isEqualByComparingTo("2500000");
        assertThat(TravelQueryParser.budget("Ngân sách từ 1,5 đến 2 triệu")).isEqualByComparingTo("2000000");
        assertThat(TravelQueryParser.budget("Khoảng 500k đến 1tr")).isEqualByComparingTo("1000000");
        assertThat(TravelQueryParser.budget("Budget $50-$80 for 2 guests")).isEqualByComparingTo(
                new BigDecimal("80").multiply(TravelQueryParser.usdToVndRate()));
        assertThat(TravelQueryParser.requestsBudget("dưới 2tr5")).isTrue();

        assertThat(TravelQueryParser.partySize("Lên lịch cho nhóm mình gồm 2 người lớn và 2 trẻ em 6 tuổi")).isEqualTo(4);
        assertThat(TravelQueryParser.partySize("2 vợ chồng và 2 con nhỏ")).isEqualTo(4);
        assertThat(TravelQueryParser.partySize("2 người lớn, 2 trẻ em và 1 người lớn tuổi")).isEqualTo(5);
        assertThat(TravelQueryParser.partySize("2 adults and 2 children")).isEqualTo(4);
        assertThat(TravelQueryParser.partySize("2 người lớn và 2 trẻ em, à không 5 người")).isEqualTo(5);
        assertThat(TravelQueryParser.partySize("len giup mik lich di bien mai 2 ng")).isEqualTo(2);
        assertThat(TravelQueryParser.partySize("Mai đi biển ĐN 2 đứa")).isEqualTo(2);
        assertThat(TravelQueryParser.partySize("Nhóm 3 bạn muốn đi chèo SUP")).isEqualTo(3);
        assertThat(TravelQueryParser.partySize("Đi chơi 2 ngày, ngân sách 1 triệu")).isNull();

        var unitless = new TravelRequest("Ngân sách 500 cho 3 người, tìm SUP ngày 2026-12-01.", null, null, null,
                date, date, null, null, null, null, null, null, null, null, null).context();
        assertThat(unitless.totalBudget()).isNull();
        assertThat(unitless.criteria().clarificationQuestions()).contains("BUDGET_REQUIRED");

        var malformed = new TravelRequest("Tìm tour lặn cho 3 người, ngân sách dưới 400.00.0đ/người", null, null, null,
                date, date, null, null, null, null, null, null, null, null, null).context();
        assertThat(malformed.totalBudget()).isNull();
        assertThat(malformed.criteria().clarificationQuestions()).contains("BUDGET_REQUIRED");

        assertThat(TravelQueryParser.isMultiActivityOrMultiAreaRequest("Tìm tour chèo SUP cho 2 người và ghi giá từng hoạt động")).isFalse();

        when(data.search(any())).thenReturn(List.of());
        var vndCtx = new TravelRequest(vndPrompt, null, null, null, date, date,
                null, null, null, null, null, null, null, null, null).context();
        discovery.execute(vndCtx, "RECOMMENDATION", SupportedLanguage.VI);
        verify(data).search(argThat(q -> q.keyword() == null && q.includedActivities().isEmpty()));
    }

    @Test void generalizedNegationSelfCorrectionLogisticsAndColloquialRulesWorkAcrossVariants() {
        assertThat(TravelQueryParser.excludedActivities("chơi gì cũng được trừ lặn biển và cano"))
                .containsExactly("cano", "lan");
        assertThat(TravelQueryParser.includedActivities("chơi gì cũng được trừ lặn biển và cano")).isEmpty();
        assertThat(TravelQueryParser.excludedActivities("thay vì đi lặn biển thì mình muốn chèo SUP và kayak"))
                .containsExactly("lan");
        assertThat(TravelQueryParser.includedActivities("thay vì đi lặn biển thì mình muốn chèo SUP và kayak"))
                .containsExactly("kayak", "sup");
        assertThat(TravelQueryParser.excludedActivities("có chèo SUP nhưng không chơi mô tô nước và dù bay"))
                .containsExactlyInAnyOrder("mo to nuoc", "du bay");

        assertThat(TravelQueryParser.requestedDayParts("mình không muốn đi buổi sáng, chỉ đi buổi chiều thôi"))
                .containsExactly(DayPart.AFTERNOON);
        assertThat(TravelQueryParser.activityDayParts("đừng xếp SUP buổi chiều nhé, chỉ chèo SUP buổi sáng và chiều đi lặn san hô"))
                .containsEntry("sup", DayPart.MORNING)
                .containsEntry("lan", DayPart.AFTERNOON);

        String narrativeWithFlight = "Bọn mình có 2 người, tổng ngân sách cho cả hai khoảng 2 triệu đồng, sáng mai muốn chèo SUP ở Mân Thái rồi chiều thêm một hoạt động nhẹ nhàng nữa vì tối còn bay chuyến 21h.";
        var narrativeCtx = new TravelRequest(narrativeWithFlight, null, null, null, date, date,
                null, null, null, null, null, null, null, null, null).context();
        assertThat(narrativeCtx.dayStart()).isEqualTo(LocalTime.of(5, 0));
        assertThat(narrativeCtx.dayEnd()).isEqualTo(LocalTime.of(18, 30));
        assertThat(TravelQueryParser.isMultiActivityOrMultiAreaRequest(narrativeWithFlight)).isTrue();

        assertThat(TravelQueryParser.budget("ngân sách 1 triệu, à thôi nâng lên 2 triệu đi")).isEqualByComparingTo("2000000");
        assertThat(TravelQueryParser.budget("tầm 2 củ cả nhóm")).isEqualByComparingTo("2000000");
        assertThat(TravelQueryParser.budget("ngân sách 1 củ rưỡi")).isEqualByComparingTo("1500000");
        assertThat(TravelQueryParser.budget("ngân sách dưới 5 xị mỗi người")).isEqualByComparingTo("500000");
        assertThat(TravelQueryParser.budget("tổng ngân sách hai triệu đồng")).isEqualByComparingTo("2000000");
        assertThat(TravelQueryParser.budget("budget tầm 1m5-2m total")).isEqualByComparingTo("2000000");
        assertThat(TravelQueryParser.budget("sóng cao 2m ở biển Mỹ Khê")).isNull();
        assertThat(TravelQueryParser.perPersonBudget("tối đa 600k/đầu người")).isTrue();

        assertThat(TravelQueryParser.date("ngày mốt")).isEqualTo(LocalDate.now(TravelContext.ZONE).plusDays(2));
        assertThat(TravelQueryParser.date("ngày 05-12-2026")).isEqualTo(LocalDate.of(2026, 12, 5));
        assertThat(TravelQueryParser.partySize("2 lớn 2 nhỏ")).isEqualTo(4);
        assertThat(TravelQueryParser.partySize("vợ chồng mình và 2 bé 3 tuổi với 7 tuổi")).isEqualTo(4);
        assertThat(TravelQueryParser.partySize("một mình tôi")).isEqualTo(1);
        assertThat(TravelQueryParser.mentionsCollectiveGroup("hội bạn thân của mình")).isTrue();
    }

    @Test void exactNameMatchRanksNamedServiceFirstOverHigherRatedSibling() {
        var slotDate = date;
        var slotOpt = new Option(UUID.randomUUID(), "Standard", "PER_PERSON", new BigDecimal("250000"),
                2, new BigDecimal("500000"), "Gear",
                List.of(new Slot(UUID.randomUUID(), slotDate, LocalTime.of(8, 0), LocalTime.of(10, 0), 10)), 4);
        var unrelatedHigherRated = new PublishedService(
                UUID.randomUUID(), UUID.randomUUID(), "Thuê kayak đơn hoặc đôi – DNOA", "Kayak",
                UUID.randomUUID(), "Kayak", "kayak", "Da Nang", 16.07, 108.24, 60, false,
                new BigDecimal("4.50"), 25, List.of(slotOpt));
        var exactNamed = new PublishedService(
                UUID.randomUUID(), UUID.randomUUID(), "Kayak kết hợp trải nghiệm biển – DNOA", "Kayak",
                UUID.randomUUID(), "Kayak", "kayak", "Da Nang", 16.07, 108.24, 120, false,
                new BigDecimal("4.20"), 20, List.of(slotOpt));

        when(data.searchPage(any())).thenReturn(new SearchPage(
                List.of(unrelatedHigherRated, exactNamed), null, true, 2, List.of()));
        var ctx = new TravelRequest("Kayak kết hợp trải nghiệm biển DNOA", null, null, 2,
                slotDate, slotDate, null, null, null, null, null, null, null, null, null).context();

        var result = discovery.execute(ctx, "SEARCH", SupportedLanguage.VI);

        assertThat(result.candidates()).hasSize(2);
        assertThat(result.candidates().get(0).service().name())
                .isEqualTo("Kayak kết hợp trải nghiệm biển – DNOA");
    }
}
