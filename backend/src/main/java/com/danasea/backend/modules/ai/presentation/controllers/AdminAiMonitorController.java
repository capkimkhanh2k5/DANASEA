package com.danasea.backend.modules.ai.presentation.controllers;

import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.danasea.backend.modules.ai.application.usecases.GetAdminAiMonitorUseCase;
import com.danasea.backend.modules.ai.application.usecases.GetAdminAiMonitorUseCase.EventsResponse;
import com.danasea.backend.modules.ai.application.usecases.GetAdminAiMonitorUseCase.OverviewResponse;
import com.danasea.backend.modules.ai.application.usecases.GetAdminAiMonitorUseCase.ProbeResponse;

import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/admin/ai/monitor")
@PreAuthorize("hasRole('ADMIN')")
@RequiredArgsConstructor
public class AdminAiMonitorController {

    private final GetAdminAiMonitorUseCase monitorUseCase;

    @GetMapping("/overview")
    public ResponseEntity<OverviewResponse> getOverview(
            @RequestParam(defaultValue = "24h") String window) {
        return ResponseEntity.ok(monitorUseCase.getOverview(window));
    }

    @GetMapping("/events")
    public ResponseEntity<EventsResponse> getEvents(
            @RequestParam(defaultValue = "50") int limit,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String route) {
        return ResponseEntity.ok(monitorUseCase.getEvents(limit, status, route));
    }

    @PostMapping("/probe")
    public ResponseEntity<ProbeResponse> runProbe(
            @RequestParam(defaultValue = "false") boolean includeCompletion) {
        return ResponseEntity.ok(monitorUseCase.runProbe(includeCompletion));
    }
}
