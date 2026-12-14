package com.danasea.backend.modules.weather.application.dtos;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

import jakarta.validation.constraints.PositiveOrZero;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import tools.jackson.core.JacksonException;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.ValueDeserializer;
import tools.jackson.databind.annotation.JsonDeserialize;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UpdateCategorySafetyRuleRequest {

    @PositiveOrZero(message = "{validation.weather.non_negative}")
    private Double cautionWaveHeightM;

    @PositiveOrZero(message = "{validation.weather.non_negative}")
    private Double maxWaveHeightM;

    @PositiveOrZero(message = "{validation.weather.non_negative}")
    private Double cautionWindSpeedKmh;

    @PositiveOrZero(message = "{validation.weather.non_negative}")
    private Double maxWindSpeedKmh;

    @PositiveOrZero(message = "{validation.weather.non_negative}")
    private Double maxWindGustKmh;

    @PositiveOrZero(message = "{validation.weather.non_negative}")
    private Double maxOceanCurrentMs;

    @PositiveOrZero(message = "{validation.weather.non_negative}")
    private Double minVisibilityM;

    @JsonDeserialize(using = FatalThunderstormCodesDeserializer.class)
    private String fatalThunderstormCodes;

    public void setFatalThunderstormCodes(Object value) {
        if (value == null) {
            this.fatalThunderstormCodes = null;
        } else if (value instanceof Collection<?> col) {
            this.fatalThunderstormCodes = col.stream()
                    .map(item -> Objects.toString(item, ""))
                    .collect(Collectors.joining(","));
        } else {
            this.fatalThunderstormCodes = value.toString();
        }
    }

    /**
     * Deserializes {@code fatalThunderstormCodes} from either a CSV string or a JSON array of codes.
     */
    public static class FatalThunderstormCodesDeserializer extends ValueDeserializer<String> {
        @Override
        public String deserialize(JsonParser p, DeserializationContext ctxt) throws JacksonException {
            JsonToken token = p.currentToken();
            if (token == JsonToken.VALUE_NULL) {
                return null;
            }
            if (token == JsonToken.VALUE_STRING || token == JsonToken.VALUE_NUMBER_INT) {
                return p.getValueAsString();
            }
            if (token == JsonToken.START_ARRAY) {
                List<String> parts = new ArrayList<>();
                while (p.nextToken() != JsonToken.END_ARRAY) {
                    JsonToken itemToken = p.currentToken();
                    if (itemToken == JsonToken.VALUE_NULL) {
                        parts.add("");
                    } else if (itemToken == JsonToken.VALUE_STRING || itemToken == JsonToken.VALUE_NUMBER_INT) {
                        parts.add(p.getValueAsString());
                    } else {
                        return (String) ctxt.handleUnexpectedToken(String.class, p);
                    }
                }
                return String.join(",", parts);
            }
            return (String) ctxt.handleUnexpectedToken(String.class, p);
        }
    }
}
