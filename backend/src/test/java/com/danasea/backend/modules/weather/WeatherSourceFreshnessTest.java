package com.danasea.backend.modules.weather;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup;

import com.danasea.backend.modules.weather.application.dtos.WeatherInfoDto;
import com.danasea.backend.modules.weather.application.ports.output.WeatherCacheRepositoryPort;
import com.danasea.backend.modules.weather.application.ports.output.WeatherProviderPort;
import com.danasea.backend.modules.weather.application.usecases.GetWeatherInfoUseCase;
import com.danasea.backend.modules.weather.domain.models.WeatherCache;
import com.danasea.backend.modules.weather.infrastructure.adapters.WeatherForecastCacheService;
import com.danasea.backend.modules.weather.infrastructure.adapters.WeatherProviderAdapter;
import com.danasea.backend.modules.weather.infrastructure.api.OpenMeteoApiClient;
import com.danasea.backend.modules.weather.infrastructure.api.dtos.OpenMeteoMarineResponse;
import com.danasea.backend.modules.weather.infrastructure.api.dtos.OpenMeteoWeatherResponse;
import com.danasea.backend.modules.weather.presentation.controllers.WeatherController;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.time.Instant;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;

class WeatherSourceFreshnessTest {
    @Test
    void redisStaleFallbackSurvivesProcessRestartWithoutResettingSourceAge() throws Exception {
        var redis = mock(StringRedisTemplate.class, RETURNS_DEEP_STUBS);
        var mapper = JsonMapper.builder().build();
        var old = new OpenMeteoWeatherResponse();
        long timestamp = Instant.now().minusSeconds(5400).toEpochMilli();
        old.setSourceFetchedAtEpochMillis(timestamp);
        when(redis.opsForValue().get(anyString())).thenReturn(mapper.writeValueAsString(old));
        var cache = new WeatherForecastCacheService(redis, mapper);
        var fetches = new AtomicInteger();
        var result =
                cache.getOrFetchWeather(
                        16,
                        108,
                        () -> {
                            fetches.incrementAndGet();
                            throw new IllegalStateException("Timeout");
                        });
        assertEquals(1, fetches.get());
        assertEquals(timestamp, result.getSourceFetchedAtEpochMillis());
        assertFalse(cache.isWeatherCached(16, 108));
    }

    @Test
    void nullUpstreamFallsBackButExpiredRedisDataIsRejected() throws Exception {
        var redis = mock(StringRedisTemplate.class, RETURNS_DEEP_STUBS);
        var mapper = JsonMapper.builder().build();
        var old = new OpenMeteoWeatherResponse();
        old.setSourceFetchedAtEpochMillis(Instant.now().minusSeconds(5400).toEpochMilli());
        when(redis.opsForValue().get(anyString())).thenReturn(mapper.writeValueAsString(old));
        assertNotNull(
                new WeatherForecastCacheService(redis, mapper)
                        .getOrFetchWeather(16, 108, () -> null));
        old.setSourceFetchedAtEpochMillis(Instant.now().minusSeconds(7260).toEpochMilli());
        when(redis.opsForValue().get(anyString())).thenReturn(mapper.writeValueAsString(old));
        assertThrows(
                IllegalStateException.class,
                () ->
                        new WeatherForecastCacheService(redis, mapper)
                                .getOrFetchWeather(
                                        16,
                                        108,
                                        () -> {
                                            throw new IllegalStateException("Timeout");
                                        }));
    }

    @Test
    void publicResponsePreservesOriginalAgeFromInnerCache() {
        var provider = mock(WeatherProviderPort.class);
        var repository = mock(WeatherCacheRepositoryPort.class);
        var mapper = JsonMapper.builder().findAndAddModules().build();
        when(repository.getLatestByLocation(anyString())).thenReturn(Optional.empty());
        Instant timestamp = Instant.now().minusSeconds(5400);
        when(provider.getWeatherByCoordinates(anyDouble(), anyDouble()))
                .thenReturn(
                        WeatherInfoDto.WeatherData.builder()
                                .temperature(28.0)
                                .sourceFetchedAt(timestamp)
                                .build());
        var response = new GetWeatherInfoUseCase(repository, mapper, provider).execute(16, 108);
        assertEquals(timestamp, response.getFetchedAt());
        assertTrue(response.isStale());
        assertEquals("METEOROLOGY_ONLY", response.getDataCoverage());
        assertFalse(response.isEstimatedMarine());
        var saved = ArgumentCaptor.forClass(WeatherCache.class);
        verify(repository).save(saved.capture());
        assertEquals(timestamp, saved.getValue().getFetchedAt().toInstant());
    }

    @Test
    void coldFetchAfterProviderLatencySucceedsOnFirstRequest() throws Exception {
        var client = mock(OpenMeteoApiClient.class);
        var repository = mock(WeatherCacheRepositoryPort.class);
        var mapper = JsonMapper.builder().findAndAddModules().build();
        when(repository.getLatestByLocation(anyString())).thenReturn(Optional.empty());
        var weather = new OpenMeteoWeatherResponse();
        var currentWeather = new OpenMeteoWeatherResponse.CurrentData();
        currentWeather.setTemperature2m(27.5);
        weather.setCurrent(currentWeather);
        var marine = new OpenMeteoMarineResponse();
        var currentMarine = new OpenMeteoMarineResponse.CurrentData();
        currentMarine.setWaveHeight(0.8);
        marine.setCurrent(currentMarine);
        when(client.fetchWeather(16.048901, 108.25189))
                .thenAnswer(invocation -> {
                    Thread.sleep(25);
                    return weather;
                });
        when(client.fetchMarine(16.048901, 108.25189)).thenReturn(marine);

        var provider = new WeatherProviderAdapter(client);
        var useCase = new GetWeatherInfoUseCase(repository, mapper, provider);
        var mvc = standaloneSetup(new WeatherController(useCase, null)).build();
        mvc.perform(get("/api/weather/current").param("lat", "16.048901").param("lng", "108.25189"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fetchedAt").exists())
                .andExpect(jsonPath("$.weather.temperature").value(27.5))
                .andExpect(jsonPath("$.dataCoverage").value("FULL_MARINE_AND_METEOROLOGY"));
        var saved = ArgumentCaptor.forClass(WeatherCache.class);
        verify(repository).save(saved.capture());
        assertEquals(Instant.ofEpochMilli(weather.getSourceFetchedAtEpochMillis()), saved.getValue().getFetchedAt().toInstant());
    }

    @ParameterizedTest
    @CsvSource({"10, -10", "-10, 10", "-10, -7260"})
    void futureOrExpiredSourceTimestampIsRejected(long weatherOffsetSeconds, long marineOffsetSeconds) {
        var provider = mock(WeatherProviderPort.class);
        var repository = mock(WeatherCacheRepositoryPort.class);
        var mapper = JsonMapper.builder().findAndAddModules().build();
        when(repository.getLatestByLocation(anyString())).thenReturn(Optional.empty());
        Instant now = Instant.now();
        when(provider.getWeatherByCoordinates(anyDouble(), anyDouble()))
                .thenReturn(WeatherInfoDto.WeatherData.builder()
                        .temperature(27.5)
                        .sourceFetchedAt(now.plusSeconds(weatherOffsetSeconds))
                        .build());
        when(provider.getMarineByCoordinates(anyDouble(), anyDouble()))
                .thenReturn(WeatherInfoDto.MarineData.builder()
                        .waveHeight(0.8)
                        .sourceFetchedAt(now.plusSeconds(marineOffsetSeconds))
                        .build());

        var response = new GetWeatherInfoUseCase(repository, mapper, provider).execute(16.048901, 108.25189);
        assertNull(response);
        verify(repository, never()).save(any(WeatherCache.class));
    }
}
