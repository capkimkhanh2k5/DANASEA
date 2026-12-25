package com.danasea.backend.modules.ai.infrastructure.redis;

import com.danasea.backend.modules.ai.application.ports.RateLimiterPort;
import com.danasea.backend.modules.ai.domain.TrustTier;
import com.danasea.backend.modules.ai.domain.exceptions.AiServiceUnavailableException;
import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.BucketConfiguration;
import io.github.bucket4j.redis.lettuce.cas.LettuceBasedProxyManager;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.time.Duration;

@Component
public class RedisRateLimiter implements RateLimiterPort {

    private static final Logger log = LoggerFactory.getLogger(RedisRateLimiter.class);

    private static final String IP_RATE_LIMIT_PREFIX = "ai:ratelimit:ip:";
    private static final String USER_RATE_LIMIT_PREFIX = "ai:ratelimit:user:";
    private static final String USER_DEGRADED_RATE_LIMIT_PREFIX = "ai:ratelimit:user:degraded:";
    private static final String ANON_RATE_LIMIT_PREFIX = "ai:ratelimit:anon:";

    private static final int IP_CAPACITY_PER_MINUTE = 100;
    private static final int UNVERIFIED_CAPACITY_PER_MINUTE = 5;
    private static final int VERIFIED_CAPACITY_PER_MINUTE = 20;
    private static final int TRUSTED_CAPACITY_PER_MINUTE = 50;

    private final LettuceBasedProxyManager<byte[]> proxyManager;

    public RedisRateLimiter(LettuceBasedProxyManager<byte[]> proxyManager) {
        this.proxyManager = proxyManager;
    }

    @Override
    public boolean isAllowed(String userId, String ipAddress, TrustTier tier) {
        if (tier == TrustTier.RESTRICTED) {
            return false;
        }

        TrustTier effectiveTier = tier;
        boolean ipDegraded = false;
        // Layer 1: IP Anomaly Detection (soft throttle)
        if (ipAddress != null && !ipAddress.isBlank()) {
            byte[] ipKey = (IP_RATE_LIMIT_PREFIX + ipAddress).getBytes(StandardCharsets.UTF_8);
            BucketConfiguration ipConfig = BucketConfiguration.builder()
                    .addLimit(Bandwidth.builder()
                            .capacity(IP_CAPACITY_PER_MINUTE)
                            .refillGreedy(IP_CAPACITY_PER_MINUTE, Duration.ofMinutes(1))
                            .build())
                    .build();

            boolean ipAllowed = tryConsume(ipKey, ipConfig);
            if (!ipAllowed && effectiveTier != TrustTier.RESTRICTED) {
                // Soft throttle: Degrade tier for this request if IP is spamming
                effectiveTier = TrustTier.UNVERIFIED;
                ipDegraded = true;
            }
        }

        // Layer 2: User token bucket based on TrustTier
        if (userId != null && !userId.isBlank()) {
            if (effectiveTier == TrustTier.RESTRICTED) {
                return false;
            }

            int tierCapacity = switch (effectiveTier) {
                case UNVERIFIED -> UNVERIFIED_CAPACITY_PER_MINUTE;
                case VERIFIED -> VERIFIED_CAPACITY_PER_MINUTE;
                case TRUSTED -> TRUSTED_CAPACITY_PER_MINUTE;
                case RESTRICTED -> 0; // handled above
            };

            if (tierCapacity == 0) {
                return false;
            }

            String userPrefix = ipDegraded ? USER_DEGRADED_RATE_LIMIT_PREFIX : USER_RATE_LIMIT_PREFIX;
            byte[] userKey = (userPrefix + userId).getBytes(StandardCharsets.UTF_8);
            BucketConfiguration userConfig = BucketConfiguration.builder()
                    .addLimit(Bandwidth.builder()
                            .capacity(tierCapacity)
                            .refillGreedy(tierCapacity, Duration.ofMinutes(1))
                            .build())
                    .build();

            return tryConsume(userKey, userConfig);
        } else if (ipAddress != null && !ipAddress.isBlank()) {
            // Anonymous / Guest session: Apply key ai:ratelimit:anon:{ip} with TrustTier.UNVERIFIED
            if (effectiveTier == TrustTier.RESTRICTED) {
                return false;
            }

            int anonCapacity = UNVERIFIED_CAPACITY_PER_MINUTE;
            byte[] anonKey = (ANON_RATE_LIMIT_PREFIX + ipAddress).getBytes(StandardCharsets.UTF_8);
            BucketConfiguration anonConfig = BucketConfiguration.builder()
                    .addLimit(Bandwidth.builder()
                            .capacity(anonCapacity)
                            .refillGreedy(anonCapacity, Duration.ofMinutes(1))
                            .build())
                    .build();

            return tryConsume(anonKey, anonConfig);
        }

        // If both userId and ipAddress are null or blank, reject to prevent rate-limit bypass
        return false;
    }

    private boolean tryConsume(byte[] key, BucketConfiguration config) {
        try {
            return proxyManager.builder().build(key, config).tryConsume(1);
        } catch (RuntimeException exception) {
            log.error("Redis rate limiter unavailable: {}", exception.getMessage());
            throw new AiServiceUnavailableException("Rate limiter service is temporarily unavailable", exception);
        }
    }
}
