package com.danasea.backend.configs;

import java.time.Clock;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.client.RestClient;

import com.danasea.backend.configs.properties.SchedulerProperties;

@Configuration
public class RuntimeConfig {

    @Bean
    Clock applicationClock(SchedulerProperties properties) {
        return Clock.system(properties.zone());
    }

    @Bean
    RestClient.Builder restClientBuilder() {
        return RestClient.builder();
    }
}
