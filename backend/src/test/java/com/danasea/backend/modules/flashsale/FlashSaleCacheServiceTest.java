package com.danasea.backend.modules.flashsale;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.danasea.backend.modules.flashsale.application.FlashSaleService.PublicOffer;
import com.danasea.backend.modules.flashsale.infrastructure.FlashSaleCacheService;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

class FlashSaleCacheServiceTest {

    private final ObjectMapper mapper = JsonMapper.builder().build();

    @AfterEach
    void cleanupTransactionSynchronization() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clear();
        }
        TransactionSynchronizationManager.setActualTransactionActive(false);
    }

    @Test
    @DisplayName("getOrLoadActiveOffers caches Jackson 3 JSON in Redis and serves hits without calling DB loader")
    @SuppressWarnings("unchecked")
    void cacheHitAndMissRoundTrip() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> ops = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(ops);

        PublicOffer offer = new PublicOffer(
                UUID.randomUUID(),
                UUID.randomUUID(),
                UUID.randomUUID(),
                "Tour Cù Lao Chàm",
                "https://cdn.example/img.jpg",
                new BigDecimal("650000.00"),
                new BigDecimal("600000.00"),
                new BigDecimal("50000.00"),
                new BigDecimal("7.6923"),
                Instant.parse("2026-12-24T00:00:00Z"),
                Instant.parse("2026-12-25T00:00:00Z"),
                10,
                "AVAILABLE",
                "VND",
                2,
                25
        );

        String serialized = mapper.writeValueAsString(List.of(offer));
        when(ops.get(anyString())).thenReturn(null).thenReturn(serialized);

        FlashSaleCacheService cache = new FlashSaleCacheService(redis, mapper);
        AtomicInteger loaderCalls = new AtomicInteger();

        // Miss -> loads from DB and writes to Redis
        List<PublicOffer> loaded = cache.getOrLoadActiveOffers(() -> {
            loaderCalls.incrementAndGet();
            return List.of(offer);
        });
        assertThat(loaded).hasSize(1);
        assertThat(loaded.get(0).maxPerUser()).isEqualTo(2);
        assertThat(loaderCalls.get()).isEqualTo(1);
        verify(ops).set(anyString(), eq(serialized), eq(Duration.ofSeconds(10)));

        // Hit -> deserializes directly from Redis
        List<PublicOffer> hit = cache.getOrLoadActiveOffers(() -> {
            loaderCalls.incrementAndGet();
            return List.of();
        });
        assertThat(hit).hasSize(1);
        assertThat(hit.get(0).flashSaleId()).isEqualTo(offer.flashSaleId());
        assertThat(hit.get(0).maxPerUser()).isEqualTo(2);
        assertThat(hit.get(0).totalQuota()).isEqualTo(25);
        assertThat(loaderCalls.get()).isEqualTo(1);
    }

    @Test
    @DisplayName("getOrLoadActiveOffers and soldOut markers fail open when Redis throws or is absent")
    @SuppressWarnings("unchecked")
    void failsOpenWhenRedisThrowsOrUnavailable() {
        FlashSaleCacheService noRedis = new FlashSaleCacheService(null, mapper);
        assertThat(noRedis.isMarkedSoldOut(UUID.randomUUID())).isFalse();
        noRedis.markSoldOut(UUID.randomUUID());
        noRedis.evictAfterCommit(UUID.randomUUID());
        assertThat(noRedis.getOrLoadActiveOffers(List::of)).isEmpty();

        StringRedisTemplate brokenRedis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> ops = mock(ValueOperations.class);
        when(brokenRedis.opsForValue()).thenReturn(ops);
        when(ops.get(anyString())).thenThrow(new RuntimeException("Redis down"));
        when(brokenRedis.hasKey(anyString())).thenThrow(new RuntimeException("Redis down"));

        FlashSaleCacheService cache = new FlashSaleCacheService(brokenRedis, mapper);
        assertThat(cache.isMarkedSoldOut(UUID.randomUUID())).isFalse();
        assertThat(cache.getOrLoadActiveOffers(List::of)).isEmpty();
    }

    @Test
    @DisplayName("markSoldOut, isMarkedSoldOut, and evictSalesAfterCommit update Redis keys outside transaction")
    @SuppressWarnings("unchecked")
    void soldOutMarkerAndEvictionWork() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> ops = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(ops);

        UUID saleId = UUID.randomUUID();
        when(redis.hasKey("danasea:flash_sale:sold_out:" + saleId)).thenReturn(true);

        FlashSaleCacheService cache = new FlashSaleCacheService(redis, mapper);
        cache.markSoldOut(saleId);
        assertThat(cache.isMarkedSoldOut(saleId)).isTrue();
        verify(ops).set(eq("danasea:flash_sale:sold_out:" + saleId), eq("1"), eq(Duration.ofSeconds(10)));
        verify(redis).delete("danasea:flash_sale:public:active");

        cache.evictSalesAfterCommit(List.of(saleId));
        verify(redis).delete("danasea:flash_sale:sold_out:" + saleId);
        verify(redis, never()).delete((String) null);
    }

    @Test
    @DisplayName("evictAfterCommit and markSoldOutAfterCommit defer Redis writes until afterCommit and skip on rollback")
    @SuppressWarnings("unchecked")
    void afterCommitHooksRunOnlyOnCommit() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> ops = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(ops);

        UUID saleA = UUID.randomUUID();
        UUID saleB = UUID.randomUUID();
        FlashSaleCacheService cache = new FlashSaleCacheService(redis, mapper);

        // Active transaction: enqueue afterCommit hooks
        TransactionSynchronizationManager.initSynchronization();
        TransactionSynchronizationManager.setActualTransactionActive(true);
        cache.markSoldOutAfterCommit(saleA);
        cache.evictAfterCommit(saleB);

        // Must NOT touch Redis before commit
        verify(redis, never()).delete(anyString());
        verify(ops, never()).set(anyString(), anyString(), any(Duration.class));

        // Simulate commit -> hooks execute
        for (TransactionSynchronization sync : TransactionSynchronizationManager.getSynchronizations()) {
            sync.afterCommit();
        }
        verify(ops).set(eq("danasea:flash_sale:sold_out:" + saleA), eq("1"), eq(Duration.ofSeconds(10)));
        verify(redis).delete("danasea:flash_sale:sold_out:" + saleB);
        verify(redis, org.mockito.Mockito.times(2)).delete("danasea:flash_sale:public:active");

        // Rollback simulation in new transaction -> clearing without calling afterCommit never executes Redis writes
        TransactionSynchronizationManager.clear();
        TransactionSynchronizationManager.initSynchronization();
        UUID saleRollback = UUID.randomUUID();
        cache.markSoldOutAfterCommit(saleRollback);
        TransactionSynchronizationManager.clear();
        verify(ops, never()).set(eq("danasea:flash_sale:sold_out:" + saleRollback), anyString(), any(Duration.class));
    }

    @Test
    @DisplayName("getOrLoadActiveOffers separates VI and EN Redis keys and eviction clears all locale keys")
    @SuppressWarnings("unchecked")
    void separatesLocaleCacheKeysAndEvictsAllLocales() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> ops = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(ops);

        PublicOffer viOffer = new PublicOffer(
                UUID.randomUUID(),
                UUID.randomUUID(),
                UUID.randomUUID(),
                "Mô tô nước",
                "https://cdn.example/img.jpg",
                new BigDecimal("650000.00"),
                new BigDecimal("600000.00"),
                new BigDecimal("50000.00"),
                new BigDecimal("7.6923"),
                Instant.parse("2026-12-24T00:00:00Z"),
                Instant.parse("2026-12-25T00:00:00Z"),
                10,
                "AVAILABLE",
                "VND",
                2
        );
        PublicOffer enOffer = new PublicOffer(
                viOffer.flashSaleId(),
                viOffer.serviceId(),
                viOffer.serviceOptionId(),
                "Jetski Experience",
                viOffer.serviceImage(),
                viOffer.originalPrice(),
                viOffer.salePrice(),
                viOffer.actualDiscountAmount(),
                viOffer.actualDiscountPercent(),
                viOffer.startsAt(),
                viOffer.endsAt(),
                viOffer.remainingQuota(),
                viOffer.availability(),
                viOffer.currency(),
                viOffer.maxPerUser()
        );

        String viJson = mapper.writeValueAsString(List.of(viOffer));
        String enJson = mapper.writeValueAsString(List.of(enOffer));
        when(ops.get("danasea:flash_sale:public:active:vi")).thenReturn(null).thenReturn(viJson);
        when(ops.get("danasea:flash_sale:public:active:en")).thenReturn(null).thenReturn(enJson);

        FlashSaleCacheService cache = new FlashSaleCacheService(redis, mapper);

        List<PublicOffer> loadedVi = cache.getOrLoadActiveOffers(SupportedLanguage.VI, () -> List.of(viOffer));
        List<PublicOffer> loadedEn = cache.getOrLoadActiveOffers(SupportedLanguage.EN, () -> List.of(enOffer));
        assertThat(loadedVi).extracting(PublicOffer::serviceName).containsExactly("Mô tô nước");
        assertThat(loadedEn).extracting(PublicOffer::serviceName).containsExactly("Jetski Experience");

        verify(ops).set(eq("danasea:flash_sale:public:active:vi"), eq(viJson), eq(Duration.ofSeconds(10)));
        verify(ops).set(eq("danasea:flash_sale:public:active:en"), eq(enJson), eq(Duration.ofSeconds(10)));

        List<PublicOffer> hitVi = cache.getOrLoadActiveOffers(SupportedLanguage.VI, List::of);
        List<PublicOffer> hitEn = cache.getOrLoadActiveOffers(SupportedLanguage.EN, List::of);
        assertThat(hitVi).extracting(PublicOffer::serviceName).containsExactly("Mô tô nước");
        assertThat(hitEn).extracting(PublicOffer::serviceName).containsExactly("Jetski Experience");

        cache.evictActiveAfterCommit();
        verify(redis).delete("danasea:flash_sale:public:active");
        verify(redis).delete("danasea:flash_sale:public:active:vi");
        verify(redis).delete("danasea:flash_sale:public:active:en");
    }
}
