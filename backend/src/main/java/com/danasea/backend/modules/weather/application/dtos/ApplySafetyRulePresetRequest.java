package com.danasea.backend.modules.weather.application.dtos;

import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ApplySafetyRulePresetRequest {

    public enum PresetMode {
        MAX_OPEN_BOOKING,
        MIN_STRICT,
        DEFAULT_BENCHMARK
    }

    @NotNull(message = "{validation.weather.preset_mode_required}")
    private PresetMode mode;
}
