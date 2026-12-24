package com.danasea.backend.modules.flashsale.infrastructure;

import com.danasea.backend.modules.flashsale.application.FlashSaleService.PublicOffer;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@Slf4j
@Component
public class FlashSaleCacheService {

    static final String ACTIVE_OFFERS_KEY = "danasea:flash_sale:public:active";
    static final String SOLD_OUT_PREFIX = "danasea:flash_sale:sold_out:";
    private static final Duration PUBLIC_CACHE_TTL = Duration.ofSeconds(10);
    private static final Duration SOLD_OUT_TTL = Duration.ofSeconds(10);
    private static final TypeReference<List<PublicOffer>> OFFER_LIST_TYPE = new TypeReference<>() {};

    private final StringRedisTemplate redisTemplate;
    private final ObjectMapper objectMapper;

    @Autowired
    public FlashSaleCacheService(
            @Autowired(required = false) StringRedisTemplate redisTemplate,
            @Autowired(required = false) ObjectMapper objectMapper) {
        this.redisTemplate = redisTemplate;
        this.objectMapper = objectMapper;
    }

    public List<PublicOffer> getOrLoadActiveOffers(Supplier<List<PublicOffer>> loader) {
        if (redisTemplate == null || objectMapper == null) {
            return loader.get();
        }
        try {
            String cached = redisTemplate.opsForValue().get(ACTIVE_OFFERS_KEY);
            if (cached != null) {
                return objectMapper.readValue(cached, OFFER_LIST_TYPE);
            }
        } catch (Exception ex) {
            log.warn("Failed to read active Flash Sale offers from Redis, falling back to DB: {}", ex.getMessage());
        }

        List<PublicOffer> fresh = loader.get();
        try {
            redisTemplate.opsForValue().set(ACTIVE_OFFERS_KEY, objectMapper.writeValueAsString(fresh), PUBLIC_CACHE_TTL);
        } catch (Exception ex) {
            log.warn("Failed to write active Flash Sale offers to Redis: {}", ex.getMessage());
        }
        return fresh;
    }

    public boolean isMarkedSoldOut(UUID saleId) {
        if (redisTemplate == null || saleId == null) {
            return false;
        }
        try {
            return Boolean.TRUE.equals(redisTemplate.hasKey(SOLD_OUT_PREFIX + saleId));
        } catch (Exception ex) {
            log.warn("Failed to check Flash Sale sold-out marker in Redis: {}", ex.getMessage());
            return false;
        }
    }

    public void markSoldOut(UUID saleId) {
        if (redisTemplate == null || saleId == null) {
            return;
        }
        try {
            redisTemplate.opsForValue().set(SOLD_OUT_PREFIX + saleId, "1", SOLD_OUT_TTL);
            redisTemplate.delete(ACTIVE_OFFERS_KEY);
        } catch (Exception ex) {
            log.warn("Failed to mark Flash Sale sold-out in Redis: {}", ex.getMessage());
        }
    }

    public void markSoldOutAfterCommit(UUID saleId) {
        if (saleId == null) {
            return;
        }
        runAfterCommit(() -> markSoldOut(saleId));
    }

    public void evictAfterCommit(UUID saleId) {
        runAfterCommit(() -> {
            evictKey(ACTIVE_OFFERS_KEY);
            if (saleId != null) {
                evictKey(SOLD_OUT_PREFIX + saleId);
            }
        });
    }

    public void evictActiveAfterCommit() {
        runAfterCommit(() -> evictKey(ACTIVE_OFFERS_KEY));
    }

    public void evictSalesAfterCommit(List<UUID> saleIds) {
        runAfterCommit(() -> {
            evictKey(ACTIVE_OFFERS_KEY);
            if (saleIds != null) {
                for (UUID saleId : saleIds) {
                    if (saleId != null) {
                        evictKey(SOLD_OUT_PREFIX + saleId);
                    }
                }
            }
        });
    }

    private void runAfterCommit(Runnable action) {
        if (redisTemplate == null) {
            return;
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    action.run();
                }
            });
        } else {
            action.run();
        }
    }

    private void evictKey(String key) {
        try {
            redisTemplate.delete(key);
        } catch (Exception ex) {
            log.warn("Failed to evict Flash Sale cache key {}: {}", key, ex.getMessage());
        }
    }
}
