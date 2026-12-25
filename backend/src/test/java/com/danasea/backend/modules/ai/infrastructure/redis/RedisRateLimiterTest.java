package com.danasea.backend.modules.ai.infrastructure.redis;

import com.danasea.backend.modules.ai.domain.TrustTier;
import com.danasea.backend.modules.ai.domain.exceptions.AiServiceUnavailableException;
import io.github.bucket4j.BucketConfiguration;
import io.github.bucket4j.distributed.BucketProxy;
import io.github.bucket4j.distributed.proxy.RemoteBucketBuilder;
import io.github.bucket4j.redis.lettuce.cas.LettuceBasedProxyManager;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.redis.RedisConnectionFailureException;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class RedisRateLimiterTest {

    @SuppressWarnings("unchecked")
    @Test
    void usesDegradedUserBucketKeyWhenIpSoftThrottled() {
        LettuceBasedProxyManager<byte[]> proxyManager = mock(LettuceBasedProxyManager.class);
        RemoteBucketBuilder<byte[]> builder = mock(RemoteBucketBuilder.class);
        BucketProxy ipBucket = mock(BucketProxy.class);
        BucketProxy degradedUserBucket = mock(BucketProxy.class);
        when(proxyManager.builder()).thenReturn(builder);
        when(builder.build(any(), any(BucketConfiguration.class)))
                .thenReturn(ipBucket)
                .thenReturn(degradedUserBucket);
        when(ipBucket.tryConsume(1)).thenReturn(false);
        when(degradedUserBucket.tryConsume(1)).thenReturn(true);

        RedisRateLimiter limiter = new RedisRateLimiter(proxyManager);
        assertThat(limiter.isAllowed("user-42", "203.0.113.9", TrustTier.TRUSTED)).isTrue();

        ArgumentCaptor<byte[]> keyCaptor = ArgumentCaptor.forClass(byte[].class);
        ArgumentCaptor<BucketConfiguration> configCaptor = ArgumentCaptor.forClass(BucketConfiguration.class);
        verify(builder, times(2)).build(keyCaptor.capture(), configCaptor.capture());

        assertThat(new String(keyCaptor.getAllValues().get(0), StandardCharsets.UTF_8))
                .isEqualTo("ai:ratelimit:ip:203.0.113.9");
        assertThat(new String(keyCaptor.getAllValues().get(1), StandardCharsets.UTF_8))
                .isEqualTo("ai:ratelimit:user:degraded:user-42");
        assertThat(configCaptor.getAllValues().get(1).getBandwidths()[0].getCapacity()).isEqualTo(5);
    }

    @SuppressWarnings("unchecked")
    @Test
    void redisFailureThrowsAiServiceUnavailableInsteadOfGeneric500() {
        LettuceBasedProxyManager<byte[]> proxyManager = mock(LettuceBasedProxyManager.class);
        RemoteBucketBuilder<byte[]> builder = mock(RemoteBucketBuilder.class);
        when(proxyManager.builder()).thenReturn(builder);
        when(builder.build(any(), any(BucketConfiguration.class)))
                .thenThrow(new RedisConnectionFailureException("Redis connection refused"));

        RedisRateLimiter limiter = new RedisRateLimiter(proxyManager);
        assertThatThrownBy(() -> limiter.isAllowed("user-42", "203.0.113.9", TrustTier.VERIFIED))
                .isInstanceOf(AiServiceUnavailableException.class)
                .hasMessage("Rate limiter service is temporarily unavailable");
    }
}
