package com.danasea.backend.modules.ai.infrastructure.adapters;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import com.danasea.backend.modules.ai.application.ports.TravelPolicyPort;
import com.danasea.backend.modules.ai.application.tools.AiEvalFaultInjector;
import com.danasea.backend.modules.order.application.api.AiPolicyReadApi.Snapshot;
import com.danasea.backend.modules.order.application.api.AiPolicyReadApi;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

@Slf4j
@Component
@RequiredArgsConstructor
public class TravelPolicyAdapter implements TravelPolicyPort {
    private final AiPolicyReadApi policy;
    @Autowired(required = false)
    private AiEvalFaultInjector evalFaultInjector;

    @Override
    public Snapshot current() {
        if (evalFaultInjector != null && evalFaultInjector.isPolicySourceFaultActive()) {
            log.warn("AI_EVAL_FAULT_INJECTED profile=policy_unavailable tool=policy_source");
            throw new IllegalStateException("Policy data source is temporarily unavailable");
        }
        return policy.current();
    }
}
