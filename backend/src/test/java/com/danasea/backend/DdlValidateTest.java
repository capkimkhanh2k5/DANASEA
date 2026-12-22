package com.danasea.backend;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import io.github.bucket4j.redis.lettuce.cas.LettuceBasedProxyManager;

import com.danasea.backend.configs.AbstractExternalInfrastructureIntegrationTest;

@SpringBootTest()
@ActiveProfiles("test")
public class DdlValidateTest extends AbstractExternalInfrastructureIntegrationTest {
    @MockitoBean
    private LettuceBasedProxyManager proxyManager;

    @Test
    void contextLoadsAndValidatesDdl() {

    }
}
